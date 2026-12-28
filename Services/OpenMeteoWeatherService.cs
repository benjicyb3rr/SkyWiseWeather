using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using SkywiseWeather.Models;

namespace SkywiseWeather.Services;

public sealed class OpenMeteoWeatherService(HttpClient httpClient) : IWeatherService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<IReadOnlyList<Place>> SearchPlacesAsync(
        string query,
        CancellationToken cancellationToken)
    {
        var uri = "https://geocoding-api.open-meteo.com/v1/search" +
                  $"?name={Uri.EscapeDataString(query)}&count=7&language=en&format=json";
        var response = await httpClient.GetFromJsonAsync<GeocodingResponse>(
            uri,
            JsonOptions,
            cancellationToken);

        return response?.Results?
            .Where(result => result.Latitude.HasValue && result.Longitude.HasValue)
            .Select(result => new Place(
                result.Latitude!.Value,
                result.Longitude!.Value,
                result.Name ?? "Unknown place",
                result.Admin1,
                result.Country))
            .ToArray() ?? Array.Empty<Place>();
    }

    public async Task<WeatherSnapshot> GetForecastAsync(
        Place place,
        CancellationToken cancellationToken)
    {
        var uri = "https://api.open-meteo.com/v1/forecast" +
                  $"?latitude={place.Latitude.ToString(CultureInfo.InvariantCulture)}" +
                  $"&longitude={place.Longitude.ToString(CultureInfo.InvariantCulture)}" +
                  "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day," +
                  "precipitation,weather_code,wind_speed_10m,wind_direction_10m" +
                  "&hourly=temperature_2m,precipitation_probability,weather_code,uv_index" +
                  "&daily=weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,sunrise,sunset" +
                  "&forecast_days=10&timezone=auto";
        var response = await httpClient.GetFromJsonAsync<ForecastResponse>(
            uri,
            JsonOptions,
            cancellationToken);

        if (response?.Current is null)
        {
            throw new JsonException("Open-Meteo did not return current conditions.");
        }

        var current = response.Current;
        var localTime = ParseLocalTime(current.Time, "current.time");
        var hourly = response.Hourly;
        var daily = response.Daily;
        var currentHourIndex = FindCurrentHourIndex(hourly?.Time, localTime);
        var hours = ReadHourlyForecasts(hourly, currentHourIndex);
        var days = ReadDailyForecasts(daily);

        return new WeatherSnapshot(
            current.TemperatureC,
            current.FeelsLikeC,
            current.HumidityPercent,
            current.PrecipitationMm,
            current.WindKmh,
            current.WindDirectionDegrees,
            current.WeatherCode,
            current.IsDay == 1,
            localTime,
            response.TimeZone ?? "Local time",
            ReadAt(hourly?.PrecipitationProbability, currentHourIndex),
            ReadAt(hourly?.UvIndex, currentHourIndex),
            hours,
            days);
    }

    private static IReadOnlyList<HourForecast> ReadHourlyForecasts(HourlyDto? hourly, int startIndex)
    {
        if (hourly?.Time is null || hourly.Time.Length == 0)
        {
            return Array.Empty<HourForecast>();
        }

        if (startIndex < 0)
        {
            startIndex = 0;
        }

        var length = Math.Min(12, hourly.Time.Length - startIndex);
        var forecasts = new List<HourForecast>(length);
        for (var offset = 0; offset < length; offset++)
        {
            var index = startIndex + offset;
            forecasts.Add(new HourForecast(
                ParseLocalTime(hourly.Time[index], "hourly.time"),
                ReadAt(hourly.TemperatureC, index),
                ReadAt(hourly.PrecipitationProbability, index),
                (int)ReadAt(hourly.WeatherCode, index),
                ReadAt(hourly.UvIndex, index)));
        }

        return forecasts;
    }

    private static IReadOnlyList<DayForecast> ReadDailyForecasts(DailyDto? daily)
    {
        if (daily?.Time is null)
        {
            return Array.Empty<DayForecast>();
        }

        var forecasts = new List<DayForecast>(daily.Time.Length);
        for (var index = 0; index < daily.Time.Length; index++)
        {
            var dateTime = ParseLocalTime(daily.Time[index], "daily.time");
            forecasts.Add(new DayForecast(
                DateOnly.FromDateTime(dateTime),
                ReadAt(daily.TemperatureMaxC, index),
                ReadAt(daily.TemperatureMinC, index),
                (int)ReadAt(daily.WeatherCode, index),
                ReadAt(daily.UvIndexMax, index),
                ParseOptionalLocalTime(daily.Sunrise, index),
                ParseOptionalLocalTime(daily.Sunset, index)));
        }

        return forecasts;
    }

    private static int FindCurrentHourIndex(string[]? times, DateTime currentTime)
    {
        if (times is null || times.Length == 0)
        {
            return -1;
        }

        for (var index = 0; index < times.Length; index++)
        {
            if (DateTime.TryParse(
                    times[index],
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.None,
                    out var hour) &&
                hour >= currentTime)
            {
                return index;
            }
        }

        return 0;
    }

    private static DateTime ParseLocalTime(string? value, string field)
    {
        if (DateTime.TryParse(
                value,
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var localTime))
        {
            return DateTime.SpecifyKind(localTime, DateTimeKind.Unspecified);
        }

        throw new JsonException($"Open-Meteo returned an invalid {field} value.");
    }

    private static DateTime? ParseOptionalLocalTime(string[]? values, int index)
    {
        if (values is null || index >= values.Length ||
            !DateTime.TryParse(
                values[index],
                CultureInfo.InvariantCulture,
                DateTimeStyles.None,
                out var localTime))
        {
            return null;
        }

        return DateTime.SpecifyKind(localTime, DateTimeKind.Unspecified);
    }

    private static int ReadAt(int[]? values, int index) =>
        values is not null && index >= 0 && index < values.Length ? values[index] : 0;

    private static double ReadAt(double[]? values, int index) =>
        values is not null && index >= 0 && index < values.Length ? values[index] : 0;

    private sealed class GeocodingResponse
    {
        [JsonPropertyName("results")]
        public GeocodingResult[]? Results { get; init; }
    }

    private sealed class GeocodingResult
    {
        [JsonPropertyName("latitude")]
        public double? Latitude { get; init; }

        [JsonPropertyName("longitude")]
        public double? Longitude { get; init; }

        [JsonPropertyName("name")]
        public string? Name { get; init; }

        [JsonPropertyName("admin1")]
        public string? Admin1 { get; init; }

        [JsonPropertyName("country")]
        public string? Country { get; init; }
    }

    private sealed class ForecastResponse
    {
        [JsonPropertyName("timezone")]
        public string? TimeZone { get; init; }

        [JsonPropertyName("current")]
        public CurrentDto? Current { get; init; }

        [JsonPropertyName("hourly")]
        public HourlyDto? Hourly { get; init; }

        [JsonPropertyName("daily")]
        public DailyDto? Daily { get; init; }
    }

    private sealed class CurrentDto
    {
        [JsonPropertyName("temperature_2m")]
        public double TemperatureC { get; init; }

        [JsonPropertyName("apparent_temperature")]
        public double FeelsLikeC { get; init; }

        [JsonPropertyName("relative_humidity_2m")]
        public int HumidityPercent { get; init; }

        [JsonPropertyName("precipitation")]
        public double PrecipitationMm { get; init; }

        [JsonPropertyName("wind_speed_10m")]
        public double WindKmh { get; init; }

        [JsonPropertyName("wind_direction_10m")]
        public int WindDirectionDegrees { get; init; }

        [JsonPropertyName("weather_code")]
        public int WeatherCode { get; init; }

        [JsonPropertyName("is_day")]
        public int IsDay { get; init; }

        [JsonPropertyName("time")]
        public string? Time { get; init; }
    }

    private sealed class HourlyDto
    {
        [JsonPropertyName("time")]
        public string[]? Time { get; init; }

        [JsonPropertyName("temperature_2m")]
        public double[]? TemperatureC { get; init; }

        [JsonPropertyName("precipitation_probability")]
        public int[]? PrecipitationProbability { get; init; }

        [JsonPropertyName("weather_code")]
        public int[]? WeatherCode { get; init; }

        [JsonPropertyName("uv_index")]
        public double[]? UvIndex { get; init; }
    }

    private sealed class DailyDto
    {
        [JsonPropertyName("time")]
        public string[]? Time { get; init; }

        [JsonPropertyName("weather_code")]
        public int[]? WeatherCode { get; init; }

        [JsonPropertyName("temperature_2m_max")]
        public double[]? TemperatureMaxC { get; init; }

        [JsonPropertyName("temperature_2m_min")]
        public double[]? TemperatureMinC { get; init; }

        [JsonPropertyName("uv_index_max")]
        public double[]? UvIndexMax { get; init; }

        [JsonPropertyName("sunrise")]
        public string[]? Sunrise { get; init; }

        [JsonPropertyName("sunset")]
        public string[]? Sunset { get; init; }
    }
}
