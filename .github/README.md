# Sozvon

Некоммерческий форк [Yogurt](https://github.com/FrigadeHQ/yogurt) (© 2026 Frigade, лицензия MIT): запись звонков, расшифровка и итоги прямо на компьютере. Frigade этот форк не выпускает и не поддерживает. Название, логотип и иконки Yogurt — [товарные знаки Frigade](../TRADEMARKS.md), здесь они заменены.

Готовых сборок пока нет, только сборка из исходников на Mac с Apple silicon.

## Собрать

Нужны Node 24, pnpm 10.7.0, CMake и Xcode Command Line Tools.

```sh
pnpm install --frozen-lockfile
cd app && node brand/build.mjs
```

Приложение появится в `app/dist/mac-arm64/Sozvon.app`.

При первом запуске оно само скачивает модели, до 20 ГБ. Если рядом стоит Yogurt, их можно взять у него: скопируйте содержимое `~/Library/Application Support/Yogurt/models` в `~/Library/Application Support/Sozvon/models`.

## Чем отличается от Yogurt

- Своё имя, иконка, цвет и идентификатор `app.sozvon.desktop`.
- Свои данные: `~/Library/Application Support/Sozvon`. Встречи установленного Yogurt не читаются и не меняются.
- Нет обновлений по сети: новая версия получается пересборкой.
- Нет публикации заметок по ссылке: она работала через сервер Frigade.
- Нет их Discord, приложения для iPhone и выбора иконок с их логотипом.

## Как устроен форк

Код Yogurt остаётся как есть, чтобы его обновления вливались без конфликтов. Всё своё лежит в `app/brand/` и применяется при сборке, а в файлах Yogurt изменён только `app/electron.vite.config.ts`.

| Файл | Что делает |
|---|---|
| `brand.mjs` | правила замены имени, список подменённых файлов и точечных правок |
| `overrides/` | свои версии файлов целиком |
| `native.mjs` | системные модули Mac с новым именем |
| `electron-builder.cjs` | упаковка и бесплатная локальная подпись |
| `check.mjs` | проверка готового приложения: не осталось ли адресов и папок Yogurt |
| `art.mjs` | рисует иконки из `overrides/logo.ts` |

Если Yogurt поменяет место, на которое опирается правка, сборка остановится и назовёт файл.

Влить свежий Yogurt:

```sh
git fetch upstream
git merge upstream/main
```

Тесты Yogurt проверяют его собственные слова, поэтому `pnpm -C app test` и `pnpm -C app e2e` работают без замены имени.

## Лицензии

[MIT](../LICENSE), авторские права Frigade сохранены. Сторонний код и модели перечислены в [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md). Часть интерфейса (`@animate-ui/react`) под MIT с Commons Clause: продавать её нельзя.
