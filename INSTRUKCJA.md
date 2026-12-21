# Faller'OS → plik .apk przez GitHub (krok po kroku)

Ta paczka zamienia Faller'OS (strona HTML/CSS/JS) w aplikację Android przy pomocy **Capacitor**.
Capacitor pakuje stronę do aplikacji z wbudowanym WebView. Budowanie robi za Ciebie **GitHub Actions**
(darmowe serwery GitHuba), więc nie musisz instalować Android Studio ani niczego na komputerze.

## Co jest w paczce

| Plik / folder | Do czego służy |
|---|---|
| `www/` | Cały Faller'OS (index.html, css, js, apps, img) |
| `package.json` | Lista narzędzi Capacitor do pobrania (`npm install`) |
| `capacitor.config.json` | Nazwa aplikacji (Faller'OS), identyfikator `pl.faller.falleros`, folder ze stroną |
| `.github/workflows/build-apk.yml` | Przepis dla GitHub Actions: jak zbudować APK |
| `icon/ic_launcher.png` | Ikona aplikacji (logo Faller'OS) |
| `scripts/set-icon.sh` | Wstawia ikonę do projektu Android podczas budowania |
| `.gitignore` | Pliki, których nie wysyłamy do repozytorium |

## Krok 1. Załóż konto i repozytorium

1. Wejdź na https://github.com i zaloguj się (albo załóż darmowe konto).
2. Kliknij **+** (prawy górny róg) → **New repository**.
3. Nazwa np. `falleros`. Może być **Public** albo **Private** (oba działają; prywatne mają miesięczny limit
   darmowych minut Actions, który w zupełności wystarczy).
4. **Nie** zaznaczaj „Add a README”. Kliknij **Create repository**.

## Krok 2. Wyślij pliki do repozytorium

### Sposób A: przez przeglądarkę (bez instalowania czegokolwiek)

1. Rozpakuj `falleros-apk.zip` na komputerze.
2. W nowym repozytorium kliknij link **uploading an existing file** (albo **Add file → Upload files**).
3. Przeciągnij **zawartość** rozpakowanego folderu (`www`, `icon`, `scripts`, `package.json`,
   `capacitor.config.json`, `INSTRUKCJA.md`, `.gitignore`), nie sam folder nadrzędny.
4. Na dole kliknij **Commit changes**.
5. **Ważne:** folder `.github` zaczyna się od kropki, więc Windows/macOS często go ukrywa i przeglądarka go
   pomija. Sprawdź, czy w repozytorium widać `.github/workflows/build-apk.yml`. Jeśli nie:
   - kliknij **Add file → Create new file**,
   - w polu nazwy wpisz dokładnie: `.github/workflows/build-apk.yml` (ukośniki same utworzą foldery),
   - wklej treść pliku `build-apk.yml` z paczki (otwórz go Notatnikiem),
   - kliknij **Commit changes**.

### Sposób B: przez Git (jeśli go masz)

```bash
cd falleros-apk
git init
git add .
git commit -m "Faller'OS + budowanie APK"
git branch -M main
git remote add origin https://github.com/TWOJA_NAZWA/falleros.git
git push -u origin main
```

## Krok 3. Poczekaj, aż GitHub zbuduje APK

1. W repozytorium otwórz zakładkę **Actions**.
2. Każde wysłanie zmian na gałąź `main` uruchamia przepływ **„Zbuduj APK”**. Możesz go też włączyć ręcznie:
   wybierz „Zbuduj APK” po lewej → **Run workflow**.
3. Budowanie trwa ok. 4–8 minut. Zielony ✔ oznacza sukces, czerwony ✖ błąd (kliknij, żeby zobaczyć, który krok).

Co robi przepływ, po kolei: pobiera kod → instaluje Node.js 24 i Javę 21 → przygotowuje Android SDK →
`npm install` (Capacitor) → `npx cap add android` i `npx cap sync` (tworzy projekt Android i kopiuje do niego
`www/`) → wstawia ikonę → `./gradlew assembleDebug` (buduje APK) → udostępnia plik do pobrania.

## Krok 4. Pobierz APK

1. Kliknij zakończone (zielone) uruchomienie w zakładce **Actions**.
2. Na dole, w sekcji **Artifacts**, kliknij **FallerOS-apk**. Pobierze się ZIP, a w nim `FallerOS.apk`.

### Opcjonalnie: stały link w „Releases”

Jeśli chcesz mieć APK na stronie wydań (wygodne do udostępniania), utwórz tag zaczynający się od `v`:
**Releases → Create a new release → Choose a tag → wpisz `v1.0` → Create new tag → Publish release**.
Przepływ uruchomi się sam i dołączy `FallerOS.apk` do tego wydania.

## Krok 5. Zainstaluj na telefonie

1. Przenieś `FallerOS.apk` na telefon (kabel, Dysk Google, e-mail…) albo pobierz go bezpośrednio na telefonie.
2. Otwórz plik. Android zapyta o zgodę na **instalowanie aplikacji z nieznanych źródeł** dla przeglądarki /
   menedżera plików. Zezwól i zainstaluj.
3. Play Protect może ostrzec, że aplikacja jest nieznana. Wybierz **Zainstaluj mimo to**.
   To normalne dla APK spoza Sklepu Play.

Wymagany Android 8.0 lub nowszy.

## Jak wprowadzać zmiany

Edytuj pliki w `www/` (bezpośrednio na GitHubie przyciskiem ✏️ albo wyślij nowe wersje). Każdy commit na `main`
zbuduje nową wersję APK. Przed instalacją nowszej wersji nie trzeba odinstalowywać starej, o ile APK pochodzi
z tego samego repozytorium (patrz uwaga o podpisie niżej).

## Dobrze wiedzieć

- **To APK typu „debug”.** Jest podpisane automatycznym kluczem testowym: instaluje się i działa normalnie, ale
  nie nadaje się do Sklepu Play. Klucz debug jest generowany na nowo na każdym serwerze GitHuba, więc czasem
  Android odmówi aktualizacji („konflikt z istniejącym pakietem”). Wtedy odinstaluj starą wersję i zainstaluj nową
  (dane Faller'OS w aplikacji zostaną wtedy wyczyszczone).
- **Internet:** Python w terminalu (Pyodide) pobiera się przy pierwszym użyciu z cdn.jsdelivr.net, a przeglądarka
  w Faller'OS otwiera strony z sieci. Reszta (pulpit, pliki, nano, Snake, przeglądarka obrazów, odtwarzacz)
  działa offline.
- **Ekran telefonu:** Faller'OS ma układ pulpitu, więc najlepiej wygląda na tablecie albo z telefonem obróconym
  poziomo.
- **Przycisk „Wstecz”** w Androidzie zamyka aplikację.
- **Nazwa i identyfikator:** zmienisz je w `capacitor.config.json` (`appName`, `appId`). Ikonę podmienisz,
  wrzucając własny kwadratowy PNG (512×512) jako `icon/ic_launcher.png`.

## Gdy coś nie działa

| Objaw | Rozwiązanie |
|---|---|
| Brak zakładki Actions / nic się nie uruchamia | Sprawdź, czy istnieje `.github/workflows/build-apk.yml` (Krok 2, punkt 5). W **Settings → Actions → General** musi być włączone „Allow all actions”. |
| Błąd w kroku „Zainstaluj zależności” | Sprawdź, czy `package.json` leży w głównym folderze repozytorium, a nie w podfolderze. |
| Błąd „could not find web assets directory” | Folder ze stroną musi nazywać się `www` i leżeć w głównym folderze repozytorium, z `index.html` w środku. |
| Błąd w „Dołącz APK do wydania” | **Settings → Actions → General → Workflow permissions → Read and write permissions → Save**. |
| Telefon nie chce zainstalować | Włącz instalowanie z nieznanych źródeł; przy aktualizacji najpierw odinstaluj starą wersję. |
