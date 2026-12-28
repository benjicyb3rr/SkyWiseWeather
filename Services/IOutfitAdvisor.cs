using SkywiseWeather.Models;

namespace SkywiseWeather.Services;

public interface IOutfitAdvisor
{
    OutfitAdvice Recommend(WeatherSnapshot weather);

    OutfitAdvice RecommendForDay(DayForecast forecast);
}
