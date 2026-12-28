using SkywiseWeather.Models;

namespace SkywiseWeather.Services;

public sealed class OutfitAdvisor : IOutfitAdvisor
{
    public OutfitAdvice Recommend(WeatherSnapshot weather) =>
        Build(
            weather.TemperatureC,
            weather.FeelsLikeC,
            weather.RainChancePercent,
            weather.PrecipitationMm,
            weather.WindKmh,
            weather.UvIndex,
            weather.WeatherCode);

    public OutfitAdvice RecommendForDay(DayForecast forecast)
    {
        var typicalTemperature = (forecast.HighC + forecast.LowC) / 2;
        var rainChance = WeatherCondition.IsRain(forecast.WeatherCode) ? 75 : 0;
        return Build(
            typicalTemperature,
            typicalTemperature,
            rainChance,
            0,
            0,
            forecast.UvIndexMax,
            forecast.WeatherCode);
    }

    private static OutfitAdvice Build(
        double temperatureC,
        double feelsLikeC,
        int rainChance,
        double precipitationMm,
        double windKmh,
        double uvIndex,
        int weatherCode)
    {
        var items = new List<ClothingItem>();
        string summary;

        if (WeatherCondition.IsStorm(weatherCode))
        {
            summary = "Stormy skies: choose waterproof layers and a sturdy umbrella.";
            items.Add(new ClothingItem("☂️", "Umbrella"));
            items.Add(new ClothingItem("🧥", "Rain jacket"));
            items.Add(new ClothingItem("🥾", "Boots"));
        }
        else if (WeatherCondition.IsSnow(weatherCode))
        {
            summary = "Snowy out: bundle up with a warm coat, scarf, and grippy boots.";
            items.Add(new ClothingItem("🧥", "Warm coat"));
            items.Add(new ClothingItem("🧣", "Scarf"));
            items.Add(new ClothingItem("🥾", "Boots"));
            items.Add(new ClothingItem("🧤", "Gloves"));
        }
        else if (rainChance >= 45 || precipitationMm >= 0.1 || WeatherCondition.IsRain(weatherCode))
        {
            summary = "Rain is likely: bring an umbrella and a waterproof jacket.";
            items.Add(new ClothingItem("☂️", "Umbrella"));
            items.Add(new ClothingItem("🧥", "Waterproof jacket"));
            items.Add(new ClothingItem("🥾", "Waterproof shoes"));
        }
        else if (feelsLikeC <= 3)
        {
            summary = "Very chilly: layer up with a warm coat, scarf, and hat.";
            items.Add(new ClothingItem("🧥", "Warm coat"));
            items.Add(new ClothingItem("🧣", "Scarf"));
            items.Add(new ClothingItem("🧢", "Hat"));
            items.Add(new ClothingItem("🧤", "Gloves"));
        }
        else if (feelsLikeC <= 10)
        {
            summary = "Chilly feel: a jacket and an extra layer will keep you comfortable.";
            items.Add(new ClothingItem("🧥", "Jacket"));
            items.Add(new ClothingItem("🧣", "Extra layer"));
        }
        else if (temperatureC >= 30 || (temperatureC >= 25 && uvIndex >= 6))
        {
            summary = "Hot and bright: wear light clothes, sunscreen, and carry water.";
            items.Add(new ClothingItem("👕", "Light clothes"));
            items.Add(new ClothingItem("🕶️", "Sunglasses"));
            items.Add(new ClothingItem("🧢", "Sun hat"));
            items.Add(new ClothingItem("🧴", "Sunscreen"));
        }
        else if (uvIndex >= 6)
        {
            summary = "Comfortable, but the sun is strong: add sunglasses and sunscreen.";
            items.Add(new ClothingItem("👕", "Light layer"));
            items.Add(new ClothingItem("🕶️", "Sunglasses"));
            items.Add(new ClothingItem("🧴", "Sunscreen"));
        }
        else
        {
            summary = "Comfortable conditions: everyday layers should feel just right.";
            items.Add(new ClothingItem("👕", "Everyday layers"));
            items.Add(new ClothingItem("🧢", "Optional cap"));
        }

        if (windKmh >= 35 && items.All(item => item.Name != "Wind layer"))
        {
            items.Add(new ClothingItem("🧥", "Wind layer"));
        }

        return new OutfitAdvice(summary, items);
    }
}
