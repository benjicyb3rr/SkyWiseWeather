using System.Globalization;
using System.Text.Json;
using SkywiseWeather.Models;

namespace SkywiseWeather.Services;

public sealed class PreferencesWeatherCache : IWeatherCache
{
    private const string LastPlaceKey = "skywise.last-place";
    private const string ForecastKeyPrefix = "skywise.forecast.";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public Task<WeatherSnapshot?> GetForecastAsync(
        Place place,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var json = Preferences.Default.Get(ForecastKey(place), string.Empty);
        var snapshot = string.IsNullOrEmpty(json)
            ? null
            : JsonSerializer.Deserialize<WeatherSnapshot>(json, JsonOptions);
        return Task.FromResult(snapshot);
    }

    public Task SaveForecastAsync(
        Place place,
        WeatherSnapshot snapshot,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        Preferences.Default.Set(ForecastKey(place), JsonSerializer.Serialize(snapshot, JsonOptions));
        return Task.CompletedTask;
    }

    public Task<Place?> GetLastPlaceAsync(CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var json = Preferences.Default.Get(LastPlaceKey, string.Empty);
        var place = string.IsNullOrEmpty(json)
            ? null
            : JsonSerializer.Deserialize<Place>(json, JsonOptions);
        return Task.FromResult(place);
    }

    public Task SaveLastPlaceAsync(Place place, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        Preferences.Default.Set(LastPlaceKey, JsonSerializer.Serialize(place, JsonOptions));
        return Task.CompletedTask;
    }

    private static string ForecastKey(Place place)
    {
        var latitude = place.Latitude.ToString("F4", CultureInfo.InvariantCulture);
        var longitude = place.Longitude.ToString("F4", CultureInfo.InvariantCulture);
        return $"{ForecastKeyPrefix}{latitude}.{longitude}";
    }
}
