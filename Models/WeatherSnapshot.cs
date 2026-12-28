using System.Globalization;

namespace SkywiseWeather.Models;

public sealed record WeatherSnapshot(
    double TemperatureC,
    double FeelsLikeC,
    int HumidityPercent,
    double PrecipitationMm,
    double WindKmh,
    int WindDirectionDegrees,
    int WeatherCode,
    bool IsDay,
    DateTime LocalTime,
    string TimeZone,
    int RainChancePercent,
    double UvIndex,
    IReadOnlyList<HourForecast> Hours,
    IReadOnlyList<DayForecast> Days);

public sealed record HourForecast(
    DateTime LocalTime,
    double TemperatureC,
    int RainChancePercent,
    int WeatherCode,
    double UvIndex)
{
    public string TimeLabel => LocalTime.ToString("h tt", CultureInfo.CurrentCulture);

    public string TemperatureLabel => $"{Math.Round(TemperatureC):0}°";

    public string RainLabel => RainChancePercent > 0 ? $"{RainChancePercent}% rain" : "Dry";

    public string Icon => WeatherCondition.Icon(WeatherCode, LocalTime.Hour is >= 6 and < 18);
}

public sealed record DayForecast(
    DateOnly Date,
    double HighC,
    double LowC,
    int WeatherCode,
    double UvIndexMax,
    DateTime? Sunrise,
    DateTime? Sunset)
{
    public string DayLabel => Date.ToString("ddd", CultureInfo.CurrentCulture);

    public string HighLowLabel => $"{Math.Round(HighC):0}° / {Math.Round(LowC):0}°";

    public string Summary => WeatherCondition.Description(WeatherCode);

    public string Icon => WeatherCondition.Icon(WeatherCode);
}
