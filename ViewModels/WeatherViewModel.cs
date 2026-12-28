using System.Collections.ObjectModel;
using System.Globalization;
using System.Text.Json;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Microsoft.Extensions.Logging;
using SkywiseWeather.Models;
using SkywiseWeather.Services;

namespace SkywiseWeather.ViewModels;

public partial class WeatherViewModel : ObservableObject
{
    private static readonly Place DefaultPlace = new(
        51.5072,
        -0.1276,
        "London",
        "England",
        "United Kingdom");

    private readonly IWeatherService _weatherService;
    private readonly IWeatherCache _weatherCache;
    private readonly IOutfitAdvisor _outfitAdvisor;
    private readonly ILogger<WeatherViewModel> _logger;
    private CancellationTokenSource? _searchCancellation;
    private CancellationTokenSource? _weatherCancellation;
    private bool _initialized;

    public WeatherViewModel(
        IWeatherService weatherService,
        IWeatherCache weatherCache,
        IOutfitAdvisor outfitAdvisor,
        ILogger<WeatherViewModel> logger)
    {
        _weatherService = weatherService;
        _weatherCache = weatherCache;
        _outfitAdvisor = outfitAdvisor;
        _logger = logger;
    }

    public ObservableCollection<Place> Suggestions { get; } = new();

    public ObservableCollection<ClothingItem> OutfitItems { get; } = new();

    public ObservableCollection<HourForecast> HourlyForecasts { get; } = new();

    public ObservableCollection<DayForecast> DailyForecasts { get; } = new();

    private string _searchText = string.Empty;
    private Place? _currentPlace;
    private WeatherSnapshot? _weather;
    private bool _isLoading;
    private bool _isLocating;
    private bool _isSearchLoading;
    private bool _isUsingCachedData;
    private string _errorMessage = string.Empty;
    private string _searchErrorMessage = string.Empty;
    private string _outfitSummary = string.Empty;
    private string _tomorrowOutfit = string.Empty;

    public string SearchText
    {
        get => _searchText;
        set => SetProperty(ref _searchText, value);
    }

    public Place? CurrentPlace
    {
        get => _currentPlace;
        private set
        {
            if (SetProperty(ref _currentPlace, value))
            {
                OnPropertyChanged(nameof(PlaceTitle));
                OnPropertyChanged(nameof(PlaceSubtitle));
            }
        }
    }

    public WeatherSnapshot? Weather
    {
        get => _weather;
        private set
        {
            if (SetProperty(ref _weather, value))
            {
                OnWeatherChanged();
            }
        }
    }

    public bool IsLoading
    {
        get => _isLoading;
        private set => SetProperty(ref _isLoading, value);
    }

    public bool IsLocating
    {
        get => _isLocating;
        private set
        {
            if (SetProperty(ref _isLocating, value))
            {
                OnPropertyChanged(nameof(CanUseLocation));
            }
        }
    }

    public bool IsSearchLoading
    {
        get => _isSearchLoading;
        private set
        {
            if (SetProperty(ref _isSearchLoading, value))
            {
                OnPropertyChanged(nameof(SearchStatusVisible));
                OnPropertyChanged(nameof(SearchStatusText));
            }
        }
    }

    public bool IsUsingCachedData
    {
        get => _isUsingCachedData;
        private set => SetProperty(ref _isUsingCachedData, value);
    }

    public string ErrorMessage
    {
        get => _errorMessage;
        private set
        {
            if (SetProperty(ref _errorMessage, value))
            {
                OnPropertyChanged(nameof(HasError));
            }
        }
    }

    public string SearchErrorMessage
    {
        get => _searchErrorMessage;
        private set
        {
            if (SetProperty(ref _searchErrorMessage, value))
            {
                OnPropertyChanged(nameof(SearchStatusVisible));
                OnPropertyChanged(nameof(SearchStatusText));
            }
        }
    }

    public string OutfitSummary
    {
        get => _outfitSummary;
        private set => SetProperty(ref _outfitSummary, value);
    }

    public string TomorrowOutfit
    {
        get => _tomorrowOutfit;
        private set => SetProperty(ref _tomorrowOutfit, value);
    }

    public string PlaceTitle => CurrentPlace?.Name ?? "Your weather";

    public string PlaceSubtitle
    {
        get
        {
            var region = CurrentPlace?.RegionLabel;
            var date = Weather?.LocalTime.ToString("dddd, MMM d", CultureInfo.CurrentCulture);
            return string.Join("  ·  ", new[] { region, date }
                .Where(value => !string.IsNullOrWhiteSpace(value)));
        }
    }

    public string LocalTimeText => Weather is null
        ? string.Empty
        : $"{Weather.LocalTime.ToString("h:mm tt", CultureInfo.CurrentCulture)} local · {Weather.TimeZone}";

    public string TemperatureText =>
        Weather is null ? "--°" : $"{Math.Round(Weather.TemperatureC):0}°";

    public string TemperatureAccessibilityText => Weather is null
        ? "Temperature unavailable"
        : $"{Math.Round(Weather.TemperatureC):0} degrees Celsius";

    public string FeelsLikeText => Weather is null
        ? string.Empty
        : $"Feels like {Math.Round(Weather.FeelsLikeC):0}°";

    public string WeatherDescription =>
        Weather is null ? string.Empty : WeatherCondition.Description(Weather.WeatherCode);

    public string WeatherIcon =>
        Weather is null ? "🌤️" : WeatherCondition.Icon(Weather.WeatherCode, Weather.IsDay);

    public string WindText => Weather is null
        ? "—"
        : $"{Weather.WindKmh:0} km/h · {CompassDirection(Weather.WindDirectionDegrees)}";

    public string HumidityText => Weather is null ? "—" : $"{Weather.HumidityPercent}%";

    public string RainChanceText =>
        Weather is null ? "—" : $"{Weather.RainChancePercent}%";

    public string UvText => Weather is null
        ? "—"
        : $"{Weather.UvIndex:0.#} · {UvDescription(Weather.UvIndex)}";

    public bool IsWeatherReady => Weather is not null;

    public bool IsWeatherEmpty => Weather is null;

    public bool HasSuggestions => Suggestions.Count > 0;

    public bool HasError => !string.IsNullOrWhiteSpace(ErrorMessage);

    public bool CanUseLocation => !IsLocating;

    public bool SearchStatusVisible =>
        IsSearchLoading || !string.IsNullOrWhiteSpace(SearchErrorMessage);

    public string SearchStatusText => IsSearchLoading
        ? "Searching places…"
        : SearchErrorMessage;

    public async Task InitializeAsync()
    {
        if (_initialized)
        {
            return;
        }

        _initialized = true;
        Place? lastPlace = null;
        try
        {
            lastPlace = await _weatherCache.GetLastPlaceAsync(CancellationToken.None);
        }
        catch (JsonException exception)
        {
            _logger.LogWarning(exception, "The saved place could not be read.");
        }
        catch (InvalidOperationException exception)
        {
            _logger.LogWarning(exception, "Saved preferences are unavailable.");
        }

        await LoadWeatherAsync(lastPlace ?? DefaultPlace);
    }

    public async Task SearchPlacesAsync(string query)
    {
        _searchCancellation?.Cancel();
        SearchErrorMessage = string.Empty;

        if (query.Trim().Length < 2)
        {
            Suggestions.Clear();
            OnPropertyChanged(nameof(HasSuggestions));
            IsSearchLoading = false;
            return;
        }

        var cancellation = new CancellationTokenSource();
        _searchCancellation = cancellation;
        IsSearchLoading = true;

        try
        {
            await Task.Delay(TimeSpan.FromMilliseconds(350), cancellation.Token);
            var places = await _weatherService.SearchPlacesAsync(query.Trim(), cancellation.Token);
            if (cancellation.IsCancellationRequested)
            {
                return;
            }

            Suggestions.Clear();
            foreach (var place in places)
            {
                Suggestions.Add(place);
            }

            OnPropertyChanged(nameof(HasSuggestions));
            if (places.Count == 0)
            {
                SearchErrorMessage = "No places found. Try a nearby city or a longer name.";
            }
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
        {
        }
        catch (OperationCanceledException exception)
        {
            _logger.LogWarning(exception, "Place search timed out.");
            if (ReferenceEquals(_searchCancellation, cancellation))
            {
                SearchErrorMessage = "Place search took too long. Please try again.";
            }
        }
        catch (HttpRequestException exception)
        {
            _logger.LogWarning(exception, "Place search failed.");
            if (ReferenceEquals(_searchCancellation, cancellation))
            {
                SearchErrorMessage = "Place search needs an internet connection. Try again shortly.";
                Suggestions.Clear();
                OnPropertyChanged(nameof(HasSuggestions));
            }
        }
        catch (JsonException exception)
        {
            _logger.LogWarning(exception, "The place search response could not be read.");
            if (ReferenceEquals(_searchCancellation, cancellation))
            {
                SearchErrorMessage = "We couldn't read those place results. Please try again.";
                Suggestions.Clear();
                OnPropertyChanged(nameof(HasSuggestions));
            }
        }
        finally
        {
            if (ReferenceEquals(_searchCancellation, cancellation))
            {
                _searchCancellation = null;
                IsSearchLoading = false;
            }

            cancellation.Dispose();
        }
    }

    [RelayCommand]
    private async Task SelectPlaceAsync(Place? place)
    {
        if (place is null)
        {
            return;
        }

        SearchText = string.Empty;
        SearchErrorMessage = string.Empty;
        Suggestions.Clear();
        OnPropertyChanged(nameof(HasSuggestions));
        await LoadWeatherAsync(place);
    }

    [RelayCommand]
    private async Task RefreshWeatherAsync()
    {
        if (CurrentPlace is not null)
        {
            await LoadWeatherAsync(CurrentPlace);
        }
    }

    [RelayCommand]
    private async Task UseMyLocationAsync()
    {
        IsLocating = true;
        ErrorMessage = string.Empty;

        try
        {
            var request = new GeolocationRequest(
                GeolocationAccuracy.Medium,
                TimeSpan.FromSeconds(12));
            var location = await Geolocation.Default.GetLocationAsync(request);
            if (location is null)
            {
                ErrorMessage = "We couldn't get a location fix. Check location services and try again.";
                return;
            }

            await LoadWeatherAsync(new Place(
                location.Latitude,
                location.Longitude,
                "My location"));
        }
        catch (PermissionException exception)
        {
            _logger.LogInformation(exception, "Location permission was not granted.");
            ErrorMessage = "Location access is off. Allow it in your device settings, or search for a place.";
        }
        catch (FeatureNotEnabledException exception)
        {
            _logger.LogInformation(exception, "Location services are disabled.");
            ErrorMessage = "Turn on location services, or search for a place instead.";
        }
        catch (FeatureNotSupportedException exception)
        {
            _logger.LogWarning(exception, "Location is not supported on this device.");
            ErrorMessage = "This device doesn't support location detection. Search for a place instead.";
        }
        catch (OperationCanceledException exception)
        {
            _logger.LogInformation(exception, "The location request timed out or was cancelled.");
            ErrorMessage = "Location took too long. Try again or search for a place.";
        }
        finally
        {
            IsLocating = false;
        }
    }

    private async Task LoadWeatherAsync(Place place)
    {
        _weatherCancellation?.Cancel();
        var cancellation = new CancellationTokenSource();
        _weatherCancellation = cancellation;

        CurrentPlace = place;
        Weather = null;
        ErrorMessage = string.Empty;
        IsUsingCachedData = false;
        IsLoading = true;

        try
        {
            var snapshot = await _weatherService.GetForecastAsync(place, cancellation.Token);
            if (cancellation.IsCancellationRequested)
            {
                return;
            }

            Weather = snapshot;
            await PersistAsync(place, snapshot, cancellation.Token);
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
        {
        }
        catch (OperationCanceledException exception)
        {
            _logger.LogWarning(exception, "The weather request timed out for {Place}.", place.DisplayName);
            await ShowCachedForecastOrErrorAsync(
                place,
                cancellation.Token,
                "The weather request timed out. Please try again.");
        }
        catch (HttpRequestException exception)
        {
            _logger.LogWarning(exception, "Weather refresh failed for {Place}.", place.DisplayName);
            await ShowCachedForecastOrErrorAsync(
                place,
                cancellation.Token,
                "No internet connection. Connect and try again.");
        }
        catch (JsonException exception)
        {
            _logger.LogWarning(exception, "The weather response could not be read for {Place}.", place.DisplayName);
            await ShowCachedForecastOrErrorAsync(
                place,
                cancellation.Token,
                "We couldn't read the latest forecast. Please try again.");
        }
        finally
        {
            if (ReferenceEquals(_weatherCancellation, cancellation))
            {
                _weatherCancellation = null;
                IsLoading = false;
            }

            cancellation.Dispose();
        }
    }

    private async Task ShowCachedForecastOrErrorAsync(
        Place place,
        CancellationToken cancellationToken,
        string fallbackMessage)
    {
        try
        {
            var cached = await _weatherCache.GetForecastAsync(place, cancellationToken);
            if (cached is not null)
            {
                Weather = cached;
                IsUsingCachedData = true;
                return;
            }
        }
        catch (JsonException exception)
        {
            _logger.LogWarning(exception, "The cached forecast could not be read for {Place}.", place.DisplayName);
        }

        if (!cancellationToken.IsCancellationRequested)
        {
            ErrorMessage = fallbackMessage;
        }
    }

    private async Task PersistAsync(
        Place place,
        WeatherSnapshot snapshot,
        CancellationToken cancellationToken)
    {
        try
        {
            await _weatherCache.SaveForecastAsync(place, snapshot, cancellationToken);
            await _weatherCache.SaveLastPlaceAsync(place, cancellationToken);
        }
        catch (JsonException exception)
        {
            _logger.LogWarning(exception, "The latest forecast could not be saved to the local cache.");
        }
        catch (InvalidOperationException exception)
        {
            _logger.LogWarning(exception, "Local preferences are unavailable; the forecast is not cached.");
        }
    }

    private void OnWeatherChanged()
    {
        OnPropertyChanged(nameof(IsWeatherReady));
        OnPropertyChanged(nameof(IsWeatherEmpty));
        OnPropertyChanged(nameof(PlaceSubtitle));
        OnPropertyChanged(nameof(LocalTimeText));
        OnPropertyChanged(nameof(TemperatureText));
        OnPropertyChanged(nameof(TemperatureAccessibilityText));
        OnPropertyChanged(nameof(FeelsLikeText));
        OnPropertyChanged(nameof(WeatherDescription));
        OnPropertyChanged(nameof(WeatherIcon));
        OnPropertyChanged(nameof(WindText));
        OnPropertyChanged(nameof(HumidityText));
        OnPropertyChanged(nameof(RainChanceText));
        OnPropertyChanged(nameof(UvText));
        UpdateForecastCollections();
    }

    private void UpdateForecastCollections()
    {
        OutfitItems.Clear();
        HourlyForecasts.Clear();
        DailyForecasts.Clear();

        if (Weather is null)
        {
            OutfitSummary = string.Empty;
            TomorrowOutfit = string.Empty;
            return;
        }

        var outfit = _outfitAdvisor.Recommend(Weather);
        OutfitSummary = outfit.Summary;
        foreach (var item in outfit.Items)
        {
            OutfitItems.Add(item);
        }

        foreach (var hour in Weather.Hours)
        {
            HourlyForecasts.Add(hour);
        }

        foreach (var day in Weather.Days)
        {
            DailyForecasts.Add(day);
        }

        var tomorrow = Weather.Days.Skip(1).FirstOrDefault();
        TomorrowOutfit = tomorrow is null
            ? "Tomorrow's outfit preview isn't available yet."
            : $"Tomorrow · {tomorrow.Date.ToString("ddd", CultureInfo.CurrentCulture)}: " +
              _outfitAdvisor.RecommendForDay(tomorrow).Summary;
    }

    private static string CompassDirection(int degrees)
    {
        var directions = new[] { "N", "NE", "E", "SE", "S", "SW", "W", "NW" };
        var index = (int)Math.Round(degrees / 45d) % directions.Length;
        return directions[index];
    }

    private static string UvDescription(double uvIndex) => uvIndex switch
    {
        < 3 => "low",
        < 6 => "moderate",
        < 8 => "high",
        < 11 => "very high",
        _ => "extreme"
    };

}
