namespace SkywiseWeather.Models;

public sealed record Place(
    double Latitude,
    double Longitude,
    string Name,
    string? Admin1 = null,
    string? Country = null)
{
    public string RegionLabel
    {
        get
        {
            var parts = new[] { Admin1, Country }
                .Where(part => !string.IsNullOrWhiteSpace(part))
                .Distinct(StringComparer.OrdinalIgnoreCase);
            return string.Join(", ", parts);
        }
    }

    public string DisplayName =>
        string.IsNullOrWhiteSpace(RegionLabel) ? Name : $"{Name}, {RegionLabel}";
}
