; Windows installer additions (electron-builder's nsis.include).
;
; An update runs the old version's uninstaller first. When that crashed (0xC0000374, heap corruption, in the old
; uninstaller itself), electron-builder's installer stopped with "Failed to uninstall old application files" and the
; person had to download the installer by hand. Every file this version needs is written over the old ones next, and
; the app data is never touched (deleteAppDataOnUninstall is off), so a failed old uninstaller is noted and the install
; carries on. Both macros: a per-machine and a per-user install are checked separately.
!include LogicLib.nsh

; The installer comes in the language of Windows, and so does what is said here: Russian, English everywhere else.
; Not as LangString: one that lacks a text for any of the installer's languages is a warning, and a warning stops the build.
!macro inLanguage VAR EN RU
  ${If} $LANGUAGE == 1049
    StrCpy ${VAR} "${RU}"
  ${Else}
    StrCpy ${VAR} "${EN}"
  ${EndIf}
!macroend

; RESULT is "1" when the folder PATH is FOLDER or lies in it. Both without a "\" at the end; == takes A and a for one letter.
!macro within RESULT PATH FOLDER
  StrLen ${RESULT} "${FOLDER}\"
  StrCpy ${RESULT} "${PATH}\" ${RESULT}
  ${If} ${RESULT} == "${FOLDER}\"
    StrCpy ${RESULT} "1"
  ${Else}
    StrCpy ${RESULT} "0"
  ${EndIf}
!macroend

; Said before the first file is written, and taken back after the last (customInstall): this folder is Panda's. The
; uninstaller, which says so otherwise, is the last file to come, and an installation can break off before it: Cancel, a
; full disk, a computer that goes off. The next one then writes over what is there, and not into a folder beside it (whatIsIn).
!define HALF_INSTALLED ".panda-installing"

; Asked for on every installation, with or without an old version, right before the files are written.
!macro customUnInstallCheck
  ${If} ${Errors}
    DetailPrint `The old version's uninstaller did not start; installing over it.`
  ${ElseIf} $R0 != 0
    DetailPrint `The old version's uninstaller failed (code $R0); installing over it.`
  ${EndIf}
  CreateDirectory "$INSTDIR"
  FileOpen $R1 "$INSTDIR\${HALF_INSTALLED}" w
  FileClose $R1
  ClearErrors
!macroend

!macro customUnInstallCheckCurrentUser
  ${If} ${Errors}
    DetailPrint `The old version's uninstaller did not start; installing over it.`
  ${ElseIf} $R0 != 0
    DetailPrint `The old version's uninstaller failed (code $R0); installing over it.`
  ${EndIf}
  ClearErrors
!macroend

; After the install folder, a page asks where to keep the AI models (usually up to 21 GB), so a small C: drive
; isn't filled. The answer goes to %APPDATA%\Panda\models-dir.txt, which the app reads (src/main/paths.ts modelsFolder).
; Not asked on updates (silent), or when models are already somewhere: nothing is ever moved.
!include nsDialogs.nsh

; An installer with pages would first ask "Anyone who uses this computer" or "Only for me"; the first needs an admin.
; Panda is always installed just for this person (perMachine: false), so that page is skipped.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!ifndef BUILD_UNINSTALLER
Var ModelsDir
Var ModelsField

; $0: a folder. $1: "panda" when the installer put a Panda there, or began to, or when uninstalling left the helper that
; only Panda has; "nothing" when it is empty or not there, else "other"
Function whatIsIn
  ${If} ${FileExists} "$0\Uninstall Panda.exe"
  ${OrIf} ${FileExists} "$0\${HALF_INSTALLED}"
  ${OrIf} ${FileExists} "$0\resources\bin\panda-system.exe"
    StrCpy $1 "panda"
    Return
  ${EndIf}
  StrCpy $1 "nothing"
  FindFirst $2 $3 "$0\*.*"
  ${DoWhile} $3 != ""
    ${If} $3 != "."
    ${AndIf} $3 != ".."
      StrCpy $1 "other"
      ${ExitDo}
    ${EndIf}
    FindNext $2 $3
  ${Loop}
  FindClose $2
  ClearErrors
FunctionEnd

; $0: the folder that was chosen, and then the one Panda goes into. $1: what is in that one (whatIsIn).
; Uninstalling empties the install folder, and so does every update, with whatever else lies there. So Panda gets a folder
; that holds nothing else: the chosen one only when it is called Panda and is new or empty, or has a Panda already, and a
; folder Panda in it otherwise. electron-builder's own rule (instFilesPre) is content with "Panda" anywhere in the path,
; as in D:\PandaModels, or in everything that belongs to a person called Panda.
Function programFolder
  StrCpy $1 $0 1 -1
  ${If} $1 == "\"
    StrCpy $0 $0 -1
  ${EndIf}
  Call whatIsIn
  StrCpy $2 $0 "" -6
  ${If} $1 == "panda"
    Return
  ${EndIf}
  ${If} $1 == "nothing"
  ${AndIf} $2 == "\Panda"
    Return
  ${EndIf}
  StrCpy $0 "$0\Panda"
  Call whatIsIn
FunctionEnd

; The page keeps its Install button off for a folder in the profile, where the meetings and models are, and where Panda's
; folder in the chosen one holds something else too. An installer without pages (/D=) does not ask here: customUnInstall
; below, and src/main/updaterWindows.ts, keep the meetings safe from it.
Function .onVerifyInstDir
  StrCpy $0 $INSTDIR
  Call programFolder
  !insertmacro within $2 "$0" "$APPDATA\Panda"
  !insertmacro within $3 "$APPDATA\Panda" "$0"
  ${If} $1 == "other"
  ${OrIf} $2 == "1"
  ${OrIf} $3 == "1"
    Abort
  ${EndIf}
FunctionEnd

; $0: a folder. $1: "1" when a file can be written in it. A folder that exists can still be closed to this person
; (one under Program Files), and the models would then never download.
Function canWrite
  CreateDirectory "$0"
  ClearErrors
  FileOpen $1 "$0\.panda-write-check" w
  ${If} ${Errors}
    StrCpy $1 "0"
    Return
  ${EndIf}
  FileClose $1
  Delete "$0\.panda-write-check"
  StrCpy $1 "1"
FunctionEnd

Function modelsPageCreate
  ${If} ${Silent}
    Abort
  ${EndIf}
  ; comes right after the page with the install folder, also when nothing is asked here
  StrCpy $0 $INSTDIR
  Call programFolder
  StrCpy $INSTDIR $0
  ; a folder chosen before (a reinstall keeps it) is asked again only when it can't be written
  ${If} ${FileExists} "$APPDATA\Panda\models-dir.txt"
    FileOpen $2 "$APPDATA\Panda\models-dir.txt" r
    FileReadWord $2 $0
    FileReadUTF16LE $2 $0
    FileClose $2
    Call canWrite
    ${If} $1 == "1"
      Abort
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "$APPDATA\Panda\models\*.*"
    Abort
  ${EndIf}
  StrCpy $ModelsDir "$APPDATA\Panda\models"
  ; the heading above the page (MUI2 isn't loaded yet where this file is included, so set directly)
  GetDlgItem $0 $HWNDPARENT 1037
  !insertmacro inLanguage $1 "Choose where the AI models go" "Куда положить модели ИИ"
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$1"
  GetDlgItem $0 $HWNDPARENT 1038
  !insertmacro inLanguage $1 "They're big, so pick a drive with space." "Они большие: выберите диск, где есть место."
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$1"
  nsDialogs::Create 1018
  Pop $0
  !insertmacro inLanguage $1 "Panda downloads its AI models once: usually up to 21 GB, depending on your computer. Choose where to keep them. A drive with room to spare is best." "Panda один раз скачает модели ИИ: обычно до 21 ГБ, смотря по компьютеру. Выберите, где их хранить. Лучше всего диск, на котором много места."
  ${NSD_CreateLabel} 0 0 100% 36u "$1"
  Pop $0
  ${NSD_CreateDirRequest} 0 44u 76% 13u "$ModelsDir"
  Pop $ModelsField
  !insertmacro inLanguage $1 "Browse..." "Обзор..."
  ${NSD_CreateBrowseButton} 78% 43u 22% 15u "$1"
  Pop $0
  ${NSD_OnClick} $0 modelsBrowse
  nsDialogs::Show
FunctionEnd

Function modelsBrowse
  ${NSD_GetText} $ModelsField $0
  !insertmacro inLanguage $1 "Folder for Panda's AI models" "Папка для моделей Panda"
  nsDialogs::SelectFolderDialog "$1" "$0"
  Pop $0
  ${If} $0 != error
    ${NSD_SetText} $ModelsField "$0"
  ${EndIf}
FunctionEnd

Function modelsPageLeave
  ${NSD_GetText} $ModelsField $ModelsDir
  ${If} $ModelsDir == ""
  ${OrIf} $ModelsDir == "$APPDATA\Panda\models"
    Delete "$APPDATA\Panda\models-dir.txt"
    Return
  ${EndIf}
  !insertmacro within $1 "$ModelsDir" "$INSTDIR"
  ${If} $1 == "1"
    !insertmacro inLanguage $1 "That folder is Panda's own, and an update would delete the models in it. Pick another one." "Это папка самой Panda, и при обновлении модели из неё удалятся. Выберите другую."
    MessageBox MB_ICONEXCLAMATION "$1"
    Abort
  ${EndIf}
  StrCpy $0 "$ModelsDir"
  Call canWrite
  ${If} $1 != "1"
    !insertmacro inLanguage $1 "Panda can't use that folder. Pick another one." "Panda не может использовать эту папку. Выберите другую."
    MessageBox MB_ICONEXCLAMATION "$1"
    Abort
  ${EndIf}
  CreateDirectory "$APPDATA\Panda"
  ; UTF-16 with a byte-order mark, so any folder name survives
  FileOpen $0 "$APPDATA\Panda\models-dir.txt" w
  FileWriteWord $0 0xFEFF
  FileWriteUTF16LE $0 "$ModelsDir"
  FileClose $0
FunctionEnd
!endif

!macro customPageAfterChangeDir
  Page custom modelsPageCreate modelsPageLeave
!macroend

; The notes are in $APPDATA\Panda, and uninstalling empties the install folder. Where Panda was installed into that very
; folder, one in it or one around it (/D=, .onVerifyInstDir above), nothing is lost: the files of the program stay behind
; instead, until the library is elsewhere. Both are compared as Windows shortens them, so a path is the same however it
; was written; one that is not there comes out empty.
; What Panda registers while it runs goes too, or Windows would go on listing a program that is gone: opening at sign-in,
; which Electron keeps under the app's id (src/main/loginItem.ts), and panda:// links. An update leaves both as they are.
!macro customUnInstall
  GetFullPathName /SHORT $R1 "$INSTDIR"
  GetFullPathName /SHORT $R2 "$APPDATA\Panda"
  StrCpy $R3 "0"
  StrCpy $R4 "0"
  ${If} $R1 != ""
  ${AndIf} ${FileExists} "$APPDATA\Panda\panda.db"
    !insertmacro within $R3 "$R2" "$R1"
    !insertmacro within $R4 "$R1" "$R2"
  ${EndIf}
  ClearErrors
  ${If} ${FileExists} "$INSTDIR\panda.db"
  ${OrIf} $R3 == "1"
  ${OrIf} $R4 == "1"
    !insertmacro inLanguage $1 "Panda is installed in the folder that holds your meetings, so nothing was removed. Move the meetings elsewhere first." "Panda установлена в папку с вашими встречами, поэтому ничего не удалено. Сначала перенесите встречи в другое место."
    MessageBox MB_OK|MB_ICONEXCLAMATION "$1" /SD IDOK
    SetErrorLevel 3
    Quit
  ${EndIf}
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
    DeleteRegKey HKCU "Software\Classes\panda"
    ClearErrors
  ${EndIf}
!macroend

; electron-builder keeps a whole copy of the installer for an updater Panda does not use.
; And the folder is written down beside the app: an update goes to the place Windows has on record, so a Panda that was
; moved or copied by hand would stay as it is, and it has to know (src/main/updaterWindows.ts)
!macro customInstall
  Delete "$LOCALAPPDATA\${APP_INSTALLER_STORE_FILE}"
  FileOpen $0 "$INSTDIR\resources\installed-in.txt" w
  FileWriteWord $0 0xFEFF
  FileWriteUTF16LE $0 "$INSTDIR"
  FileClose $0
  Delete "$INSTDIR\${HALF_INSTALLED}"
!macroend
