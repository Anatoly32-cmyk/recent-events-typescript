cd /d D:\recent-events-typescript

if exist events.html del events.html
if exist events.sqlite del events.sqlite

echo Starting event collector...
call npm start

if errorlevel 1 (
    echo ERROR: npm start failed.
    pause
    exit /b 1
)

if exist events.html (
    echo Starting events.html in your default browser...
    start "" "%CD%\events.html"
) else (
    echo ERROR: events.html was not created.
    pause
)

exit /b
