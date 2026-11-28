@echo off
REM Turns on nightly map learning. Makes up a new LEARNING_SECRET and puts the
REM same value in GitHub (for the nightly job) and in Vercel (for the website).
REM The value is never shown. Run it again any time to replace it.
REM Needs Node and the GitHub CLI (winget install --id GitHub.cli); signs you
REM in to GitHub and Vercel the first time.
setlocal
cd /d "%~dp0"
set "TMPFILE=%TEMP%\findway-learning-secret.txt"

where node >nul 2>nul || (echo Node is not installed: https://nodejs.org & goto end)
where gh >nul 2>nul || (echo Install the GitHub CLI first: winget install --id GitHub.cli, then open a new window. & goto end)

node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > "%TMPFILE%" || (echo Could not make a secret. & goto end)

echo.
echo 1 of 2: GitHub
gh auth status >nul 2>nul || gh auth login
gh secret set LEARNING_SECRET --repo uniwalletdev/wayfinder < "%TMPFILE%" || (echo GitHub did not take it. & goto end)

echo.
echo 2 of 2: Vercel
call npx --yes vercel whoami >nul 2>nul || call npx --yes vercel login
if not exist .vercel\project.json (
  call npx --yes vercel link --yes --project wayfinder --scope uniwalletdevs-projects || call npx --yes vercel link
)
call npx --yes vercel env rm LEARNING_SECRET production --yes >nul 2>nul
call npx --yes vercel env add LEARNING_SECRET production < "%TMPFILE%" || (echo Vercel did not take it. & goto end)

echo.
echo Done: LEARNING_SECRET is set in GitHub and Vercel.
echo The website uses it from its next deployment (push to main, or Redeploy in Vercel).

:end
if exist "%TMPFILE%" del "%TMPFILE%"
endlocal
pause
