namespace SkywiseWeather.Models;

public sealed record ClothingItem(string Icon, string Name);

public sealed record OutfitAdvice(string Summary, IReadOnlyList<ClothingItem> Items);
