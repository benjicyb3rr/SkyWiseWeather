using SkywiseWeather.Models;

namespace SkywiseWeather.Services;

public interface IWeatherService
{
    Task<IReadOnlyList<Place>> SearchPlacesAsync(string query, CancellationToken cancellationToken);

    Task<WeatherSnapshot> GetForecastAsync(Place place, CancellationToken cancellationToken);
}
