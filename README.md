# Skywise Weather — Web

Skywise is a browser-first weather app. Its responsive website works on desktop and phone screens; the web workflow does not require the MAUI mobile app.

## Run the website

Install the .NET 8 SDK (the repository pins SDK 8.0.428). Easiest options from the repository root:

```powershell
.\run.cmd
```

Or run it directly:

```powershell
dotnet run --project .\web\SkywiseWeather.Web.csproj --urls http://localhost:5187
```

Open `http://localhost:5187`. To build without starting the server:

```powershell
dotnet build .\web\SkywiseWeather.Web.csproj
```

In VS Code, open this folder, select **Skywise Web** in Run and Debug, then press **F5**. VS Code builds the web project and opens the site when it is ready. This needs the C# debugger extension.

No npm install, API key, Android/iOS workload, emulator, or signing certificate is needed. Browser geolocation works on localhost and HTTPS sites after permission is granted.

## Publish with GitHub Pages

The static website is published from `web/wwwroot` by `.github/workflows/deploy-pages.yml`. In the repository's **Settings → Pages**, choose **GitHub Actions** as the build and deployment source. Push to `main` to start deployment.

After the first successful deployment, the site will be available at `https://benjicyb3rr.github.io/SkyWiseWeather/`.

## Web features

- Responsive weather dashboard that reflows for narrow screens.
- Worldwide place search with autocomplete.
- Current conditions, place-local time, feels-like temperature, wind, humidity, rain probability, and UV.
- Refresh the current place's forecast on demand without searching again.
- Twelve upcoming hourly conditions and a 10-day high/low forecast.
- Outfit recommendation and a tomorrow preview.
- Photo wardrobe: save up to 12 clothing items and get weather-matched suggestions from your own closet.
- Browser geolocation, with friendly permission and network errors.
- Last successful forecast saved in browser storage for offline viewing.
- Subtle animated sky, with reduced-motion preference support.

Forecasts and place search use Open-Meteo's free APIs. Forecasts are shown in Celsius and kilometres per hour.

To use the wardrobe, add a photo for each clothing item and label its type, warmth, and whether it is waterproof. The app uses those labels to match your saved items to the forecast; it does not automatically identify clothing in photos. Photos are resized and stored only in this browser, not uploaded to a server.

## Web project layout

- `web/Program.cs` — minimal ASP.NET Core static-file host.
- `web/wwwroot/index.html` — accessible weather dashboard.
- `web/wwwroot/styles.css` — desktop and mobile responsive layout.
- `web/wwwroot/app.js` — search, Open-Meteo requests, forecast rendering, outfit advice, local cache, and animated canvas.

The original MAUI project remains at the repository root, but it is separate from the web app and is not required to run it.
