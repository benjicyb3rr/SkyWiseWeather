using SkiaSharp.Views.Maui;
using SkywiseWeather.ViewModels;

namespace SkywiseWeather;

public partial class MainPage : ContentPage
{
    private readonly WeatherViewModel _viewModel;
    private IDispatcherTimer? _animationTimer;
    private DateTime _animationStartedAt;
    private bool _initialized;

    public MainPage(WeatherViewModel viewModel)
    {
        InitializeComponent();
        _viewModel = viewModel;
        BindingContext = viewModel;
        _viewModel.PropertyChanged += OnWeatherViewModelPropertyChanged;
    }

    protected override async void OnAppearing()
    {
        base.OnAppearing();
        StartAnimation();

        if (_initialized)
        {
            return;
        }

        _initialized = true;
        await _viewModel.InitializeAsync();
    }

    protected override void OnDisappearing()
    {
        base.OnDisappearing();
        _animationTimer?.Stop();
        _animationTimer = null;
    }

    private async void OnSearchTextChanged(object sender, TextChangedEventArgs e)
    {
        await _viewModel.SearchPlacesAsync(e.NewTextValue ?? string.Empty);
    }

    private async void OnSearchCompleted(object sender, EventArgs e)
    {
        await _viewModel.SearchPlacesAsync(_viewModel.SearchText);
    }

    private void OnSkyPaintSurface(object? sender, SKPaintSurfaceEventArgs e)
    {
        var elapsed = (DateTime.UtcNow - _animationStartedAt).TotalSeconds;
        Views.SkyPainter.Draw(e.Surface.Canvas, e.Info.Width, e.Info.Height, _viewModel.Weather, elapsed);
    }

    private void StartAnimation()
    {
        if (_animationTimer is not null)
        {
            return;
        }

        _animationStartedAt = DateTime.UtcNow;
        _animationTimer = Dispatcher.CreateTimer();
        _animationTimer.Interval = TimeSpan.FromMilliseconds(50);
        _animationTimer.Tick += (_, _) => SkyCanvas.InvalidateSurface();
        _animationTimer.Start();
    }

    private void OnWeatherViewModelPropertyChanged(
        object? sender,
        System.ComponentModel.PropertyChangedEventArgs e)
    {
        if (e.PropertyName is nameof(WeatherViewModel.Weather) or nameof(WeatherViewModel.CurrentPlace))
        {
            SkyCanvas.InvalidateSurface();
        }
    }
}
