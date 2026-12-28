using SkywiseWeather.Models;

namespace SkywiseWeather.Services;

public interface IWeatherCache
{
    Task<WeatherSnapshot?> GetForecastAsync(Place place, CancellationToken cancellationToken);

    Task SaveForecastAsync(Place place, WeatherSnapshot snapshot, CancellationToken cancellationToken);

    Task<Place?> GetLastPlaceAsync(CancellationToken cancellationToken);

    Task SaveLastPlaceAsync(Place place, CancellationToken cancellationToken);
}
