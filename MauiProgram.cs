using Microsoft.Extensions.Logging;
using SkiaSharp.Views.Maui.Controls.Hosting;
using SkywiseWeather.Services;
using SkywiseWeather.ViewModels;

namespace SkywiseWeather;

public static class MauiProgram
{
	public static MauiApp CreateMauiApp()
	{
		var builder = MauiApp.CreateBuilder();
		builder
			.UseMauiApp<App>()
			.UseSkiaSharp()
			.ConfigureFonts(fonts =>
			{
				fonts.AddFont("OpenSans-Regular.ttf", "OpenSansRegular");
				fonts.AddFont("OpenSans-Semibold.ttf", "OpenSansSemibold");
			});

		builder.Services.AddSingleton(_ => new HttpClient
		{
			Timeout = TimeSpan.FromSeconds(15)
		});
		builder.Services.AddSingleton<IWeatherService, OpenMeteoWeatherService>();
		builder.Services.AddSingleton<IWeatherCache, PreferencesWeatherCache>();
		builder.Services.AddSingleton<IOutfitAdvisor, OutfitAdvisor>();
		builder.Services.AddSingleton<WeatherViewModel>();
		builder.Services.AddSingleton<MainPage>();

#if DEBUG
		builder.Logging.AddDebug();
#endif

		return builder.Build();
	}
}
