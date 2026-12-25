# Panda

Приложение для Mac и Windows, которое записывает звонки, расшифровывает их и пишет итоги. Всё происходит на вашем компьютере: ни бота в звонке, ни аккаунта, ни сервера.

[Скачать](https://github.com/AlDAani/panda/releases/latest) · [In English](#in-english)

## Что умеет

- Записывает микрофон и звук компьютера в любом приложении для звонков.
- Расшифровывает разговор по ходу и сама переходит на другой язык вместе с вами.
- Пишет итоги встречи и отвечает на вопросы по всем вашим встречам.
- Берёт название и участников из календаря Mac, а на Windows из календаря, добавленного по ссылке.
- Расшифровывает готовые аудио и видео.
- Печатает под диктовку в любом приложении.
- Связывается с приложением Panda на iPhone в вашей сети Wi-Fi, если вы это включите.
- Не показывается, когда не нужно: «Мягкое скрытие» (включено сразу), «Полная невидимость» или «Не скрывать». Режим меняется в настройках и в меню значка: на Mac он в строке меню, на Windows у часов.

Собеседники не видят, что идёт запись. Предупреждайте их и берите согласие там, где этого требует закон.

## Что нужно

Mac с Apple silicon, macOS 14.4 или новее, от 8 ГБ памяти. Либо 64-битная Windows 10 (версия 2004 или новее) или 11, тоже от 8 ГБ памяти. При первом запуске скачиваются модели: обычно до 21 ГБ, а на мощных компьютерах до 70 ГБ: на Mac с памятью от 96 ГБ, на ПК, например, с видеокартой на 24 ГБ и памятью 96 ГБ.

## Установить

### Mac

1. Скачайте `Panda-mac-arm64.zip` из [Releases](https://github.com/AlDAani/panda/releases/latest), распакуйте и перенесите Panda в «Программы».
2. Приложение не подписано Apple, поэтому при первом открытии macOS его остановит. Разрешите запуск в «Системных настройках» → «Конфиденциальность и безопасность».

### Windows

Установка, обновление, запись звука и расшифровка проверены на Windows автоматически, но настоящий звонок на ней ещё никто не записывал: сначала сделайте пробную запись.

1. Скачайте `Panda-windows-x64-setup.exe` из [Releases](https://github.com/AlDAani/panda/releases) и запустите. Права администратора не нужны: Panda ставится только для вас.
2. Установщик не подписан, поэтому SmartScreen может его остановить. Нажмите «Подробнее» → «Выполнить в любом случае».
3. Установщик спросит, куда положить саму Panda и куда модели: они занимают больше всего места.

Удаление Panda не трогает встречи: они остаются в `%APPDATA%\Panda`.

### Обновления

Новые версии Panda ищет сама (это можно выключить в настройках), но скачивает и ставит только по вашей кнопке. Проверить вручную: нажмите на панду внизу боковой панели и выберите «Проверить обновления…». Тот же пункт есть на Mac в меню Panda, а на Windows в меню значка у часов.

### iPhone

По умолчанию связь с iPhone выключена, и Panda не открывает для неё портов и ничего не объявляет в сети. Включается она в «Настройках» → «Доступ и подключения» → «iPhone». Нажмите там «Подключить телефон» и введите код с экрана в приложении на iPhone. macOS при этом спросит доступ к локальной сети, а Windows, скорее всего, разрешение в брандмауэре. На Windows связь с iPhone ещё не проверяли.

После этого телефон в той же сети Wi-Fi получает ваши встречи, папки и заметки, а его записи расшифровываются на компьютере. Всё, что идёт между ними, зашифровано. Подключить можно один телефон. Если выключить связь, порт сразу закроется, а телефон останется подключённым до следующего раза, пока вы не нажмёте «Отвязать».

## Где данные

Встречи, записи, настройки и модели лежат в `~/Library/Application Support/Panda`, на Windows в `%APPDATA%\Panda`, а модели там в папке, которую вы выбрали при установке. В интернет Panda ходит за моделями и новыми версиями, за календарём, если вы добавили его по ссылке, и в Granola, если переносите оттуда встречи. На Windows ещё за словарями для проверки правописания в заметках: они лежат на серверах Google, а на Mac проверяет сама macOS. Текст встреч уходит с компьютера, только если вы сами подключите внешний ИИ или iPhone (на него, внутри вашей сети).

## Собрать

Нужны Node 24, pnpm 10.7.0, CMake и Xcode Command Line Tools. Для Windows смотрите ниже.

```sh
pnpm install --frozen-lockfile
pnpm dev        # запустить из исходников, в отдельном профиле «Panda Dev»
pnpm dev:real   # то же, но доступ к микрофону и звуку macOS просит для Electron, а не для терминала
pnpm test       # тесты
pnpm e2e        # проверка в скрытых копиях приложения: они не трогают вашу Panda, буфер обмена и сочетания клавиш
pnpm typecheck  # типы
pnpm build      # собрать и проверить app/dist/mac-arm64/Panda.app
```

Первый запуск и первая сборка дольше: собираются программы для записи и расшифровки, исходники whisper.cpp скачиваются с GitHub.

`pnpm build --install` ставит сборку ещё и в «Программы». Если Panda в этот момент запущена, её не тронут: закройте её и выполните `pnpm build --swap --install`. Прошлая сборка остаётся в `app/dist/previous.noindex`.

Чтобы macOS не спрашивала доступы заново после каждой сборки, создайте в «Связке ключей» свой сертификат для подписи кода с именем `Panda Local` и доверьте ему подпись кода. Сборка найдёт его сама.

### Windows

Установщик собирается только на Windows. Проще всего это сделать на GitHub, секреты не нужны.

```sh
gh workflow run windows.yml            # или отправьте коммит в ветку windows-build
gh run list -w windows.yml             # номер запуска
gh run download <номер> -n panda-windows
```

Запуск собирает установщик, проверяет его и хранит 30 дней вместе с sha256. Если не прошли тесты кода, установщик лежит под именем `panda-windows-untested`, и `pnpm release` его не примет. Сам запуск ничего не публикует.

На своём компьютере нужны Node 24, pnpm 10.7.0, Git, Rust (`rustup`), Visual Studio C++ Build Tools с CMake и Vulkan SDK. `pnpm build` проверит всё и положит установщик в `app/dist/windows`. `pnpm dev` запускает Panda из исходников, как и на Mac.

### Выпуск

Поднимите версию в `app/package.json`, напишите, что нового, в `app/whats-new.json` (на карточке обновления четыре строки, по-русски это примерно 65 знаков; поместился ли текст, проверяет только `pnpm e2e`; остальное в `onGitHub`), отправьте в `main` и выполните `pnpm release`. Всё собирается на этом Mac, нужен вход в `gh`. `pnpm release --dry-run` ничего не публикует.

Чтобы выпустить и версию для Windows, соберите установщик из того же коммита и передайте его: `pnpm release --windows-run <номер запуска>` или `pnpm release --windows <папка>`. Без этого у пользователей Windows останется прежняя версия. Что нового для Windows, пишется в `whats-new.json` отдельно, в ключе `windows`: меняйте его с каждым выпуском или уберите, если общий текст подходит и для Windows.

## Лицензии

Код под [MIT](LICENSE). Сторонний код и модели перечислены в [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), среди них Parakeet TDT 0.6B v3 (NVIDIA, CC BY 4.0) и TitaNet Large (NVIDIA, CC BY 4.0). Часть интерфейса (`@animate-ui/react`) под MIT с Commons Clause: продавать её нельзя.

## In English

Panda is an app for Mac and Windows that records your calls, transcribes them and writes the notes, all on your computer. No bot joins the call, and there is no account or server.

It needs a Mac with Apple silicon, macOS 14.4 or later and 8 GB of memory. Download the zip from [Releases](https://github.com/AlDAani/panda/releases/latest), move Panda to Applications, and allow it in System Settings → Privacy & Security, since it isn't signed by Apple. The first start downloads up to 21 GB of models, or about 70 GB on a powerful computer: a Mac with 96 GB of memory or more, or a PC with, for example, a 24 GB graphics card and 96 GB of memory.

On Windows, installing, updating, recording sound and transcribing are tested automatically, but nobody has recorded a real call there yet: make a test recording first. It needs 64-bit Windows 10 (version 2004 or later) or 11 and 8 GB of memory. Run `Panda-windows-x64-setup.exe` from [Releases](https://github.com/AlDAani/panda/releases). You don't need administrator rights. The installer isn't signed, so SmartScreen may stop it: choose More info → Run anyway. Uninstalling Panda leaves your meetings in `%APPDATA%\Panda`.

Panda can work with its iPhone app over your own Wi-Fi. This is off until you turn it on in Settings → Permissions & connections → iPhone; until then Panda opens no port for it and announces nothing. Pair a phone there with the code on the screen. The phone then gets your meetings, folders and notes, and what you record on it is transcribed on the computer. What goes between them is encrypted. This has not been tried on Windows yet.

During calls and recordings Panda hides: Soft hide is on from the start, and Settings → Visibility also has Full stealth and Don’t hide. Panda looks for new versions itself, but downloads and installs one only when you say so. To check by hand, click the panda at the bottom of the sidebar, then Check for updates….

The other side can't see that you are recording. Tell them, and get consent where the law requires it.
