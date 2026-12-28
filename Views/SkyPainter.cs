using SkiaSharp;
using SkywiseWeather.Models;

namespace SkywiseWeather.Views;

public static class SkyPainter
{
    public static void Draw(SKCanvas canvas, int width, int height, WeatherSnapshot? weather, double elapsedSeconds)
    {
        var bounds = new SKRect(0, 0, width, height);
        var hour = weather?.LocalTime.Hour ?? DateTime.Now.Hour;
        var palette = GetPalette(hour);
        using var background = new SKPaint
        {
            IsAntialias = true,
            Shader = SKShader.CreateLinearGradient(
                new SKPoint(0, 0),
                new SKPoint(0, height),
                new[] { palette.Top, palette.Bottom },
                new[] { 0f, 1f },
                SKShaderTileMode.Clamp)
        };
        canvas.DrawRect(bounds, background);

        var isNight = hour < 6 || hour >= 20;
        var code = weather?.WeatherCode ?? 2;
        var hasPrecipitation = WeatherCondition.IsRain(code) ||
                               WeatherCondition.IsSnow(code) ||
                               WeatherCondition.IsStorm(code);

        if (isNight)
        {
            DrawStarsAndMoon(canvas, width, height, elapsedSeconds);
        }
        else if (!hasPrecipitation && code is not (45 or 48))
        {
            DrawSun(canvas, width, height, elapsedSeconds);
        }

        DrawClouds(canvas, width, height, elapsedSeconds, weather?.WeatherCode ?? 2);

        if (weather is not null && WeatherCondition.IsSnow(weather.WeatherCode))
        {
            DrawSnow(canvas, width, height, elapsedSeconds);
        }
        else if (weather is not null &&
                 (WeatherCondition.IsRain(weather.WeatherCode) || WeatherCondition.IsStorm(weather.WeatherCode)))
        {
            DrawRain(canvas, width, height, elapsedSeconds, WeatherCondition.IsStorm(weather.WeatherCode));
        }

        if (weather?.WeatherCode is 45 or 48)
        {
            DrawFog(canvas, width, height, elapsedSeconds);
        }

        if (weather?.WindKmh >= 22)
        {
            DrawWind(canvas, width, height, elapsedSeconds);
        }

        if (weather is not null && WeatherCondition.IsStorm(weather.WeatherCode))
        {
            DrawLightning(canvas, width, height, elapsedSeconds);
        }
    }

    private static void DrawSun(SKCanvas canvas, int width, int height, double elapsedSeconds)
    {
        var center = new SKPoint(width * 0.79f, height * 0.22f);
        var pulse = 0.94f + (float)(Math.Sin(elapsedSeconds * 0.8) * 0.025);

        using var glow = new SKPaint { IsAntialias = true, Color = new SKColor(255, 215, 136, 34) };
        canvas.DrawCircle(center, Math.Min(width, height) * 0.19f * pulse, glow);
        using var halo = new SKPaint { IsAntialias = true, Color = new SKColor(255, 224, 160, 42) };
        canvas.DrawCircle(center, Math.Min(width, height) * 0.135f * pulse, halo);
        using var sun = new SKPaint { IsAntialias = true, Color = new SKColor(255, 222, 150, 230) };
        canvas.DrawCircle(center, Math.Min(width, height) * 0.085f, sun);

        using var rays = new SKPaint
        {
            IsAntialias = true,
            Color = new SKColor(255, 235, 190, 62),
            StrokeWidth = 2,
            StrokeCap = SKStrokeCap.Round
        };
        var rayRadius = Math.Min(width, height) * 0.115f;
        var rayLength = Math.Min(width, height) * 0.035f;
        for (var index = 0; index < 12; index++)
        {
            var angle = (float)(Math.PI * 2 * index / 12 + elapsedSeconds * 0.015);
            var start = new SKPoint(
                center.X + MathF.Cos(angle) * rayRadius,
                center.Y + MathF.Sin(angle) * rayRadius);
            var end = new SKPoint(
                center.X + MathF.Cos(angle) * (rayRadius + rayLength),
                center.Y + MathF.Sin(angle) * (rayRadius + rayLength));
            canvas.DrawLine(start, end, rays);
        }
    }

    private static void DrawStarsAndMoon(SKCanvas canvas, int width, int height, double elapsedSeconds)
    {
        using var stars = new SKPaint { IsAntialias = true };
        for (var index = 0; index < 34; index++)
        {
            var x = (index * 197 + 41) % Math.Max(width, 1);
            var y = (index * 113 + 31) % Math.Max((int)(height * 0.62f), 1);
            var twinkle = 0.5f + 0.5f * MathF.Sin((float)elapsedSeconds * 1.6f + index);
            stars.Color = new SKColor(230, 239, 255, (byte)(65 + twinkle * 150));
            canvas.DrawCircle(x, y, index % 5 == 0 ? 1.8f : 1f, stars);
        }

        var moon = new SKPoint(width * 0.79f, height * 0.22f);
        using var moonGlow = new SKPaint { IsAntialias = true, Color = new SKColor(210, 224, 255, 22) };
        using var moonPaint = new SKPaint { IsAntialias = true, Color = new SKColor(230, 237, 255, 210) };
        canvas.DrawCircle(moon, Math.Min(width, height) * 0.095f, moonGlow);
        canvas.DrawCircle(moon, Math.Min(width, height) * 0.056f, moonPaint);
        using var shadow = new SKPaint { IsAntialias = true, Color = new SKColor(55, 74, 112, 220) };
        canvas.DrawCircle(moon.X + width * 0.022f, moon.Y - height * 0.012f, Math.Min(width, height) * 0.05f, shadow);
    }

    private static void DrawClouds(SKCanvas canvas, int width, int height, double elapsedSeconds, int weatherCode)
    {
        var isOvercast = weatherCode is 2 or 3 or 45 or 48 ||
                         WeatherCondition.IsRain(weatherCode) ||
                         WeatherCondition.IsStorm(weatherCode) ||
                         WeatherCondition.IsSnow(weatherCode);
        var alpha = isOvercast ? (byte)68 : (byte)32;
        var drift = (float)(elapsedSeconds * 9 % (width + 300));
        DrawCloud(canvas, width, height, -190 + drift, height * 0.34f, 1.05f, alpha);
        DrawCloud(canvas, width, height, width * 0.38f - drift * 0.47f, height * 0.47f, 0.78f, (byte)(alpha * 0.75f));
        DrawCloud(canvas, width, height, width * 0.7f + drift * 0.3f, height * 0.15f, 0.58f, (byte)(alpha * 0.65f));
    }

    private static void DrawCloud(SKCanvas canvas, int width, int height, float x, float y, float scale, byte alpha)
    {
        var cloudWidth = Math.Min(width, height) * 0.34f * scale;
        var radius = cloudWidth * 0.2f;
        using var paint = new SKPaint
        {
            IsAntialias = true,
            Color = new SKColor(231, 240, 255, alpha)
        };
        canvas.DrawCircle(x + cloudWidth * 0.25f, y, radius, paint);
        canvas.DrawCircle(x + cloudWidth * 0.48f, y - radius * 0.45f, radius * 1.25f, paint);
        canvas.DrawCircle(x + cloudWidth * 0.72f, y, radius * 0.95f, paint);
        canvas.DrawRoundRect(
            new SKRect(x + cloudWidth * 0.12f, y, x + cloudWidth * 0.84f, y + radius * 0.65f),
            radius * 0.35f,
            radius * 0.35f,
            paint);
    }

    private static void DrawRain(SKCanvas canvas, int width, int height, double elapsedSeconds, bool heavy)
    {
        using var drops = new SKPaint
        {
            IsAntialias = true,
            Color = new SKColor(194, 221, 255, heavy ? (byte)115 : (byte)78),
            StrokeWidth = heavy ? 2 : 1.4f,
            StrokeCap = SKStrokeCap.Round
        };
        var count = heavy ? 68 : 40;
        var fallDistance = (float)(elapsedSeconds * (heavy ? 420 : 290));
        for (var index = 0; index < count; index++)
        {
            var x = (index * 137 + 19) % Math.Max(width, 1);
            var y = (index * 89 + fallDistance) % Math.Max(height, 1);
            canvas.DrawLine(x, y, x - 5, y + (heavy ? 19 : 13), drops);
        }

        using var splashes = new SKPaint
        {
            IsAntialias = true,
            Color = new SKColor(202, 226, 255, 65),
            StrokeWidth = 1.2f,
            Style = SKPaintStyle.Stroke
        };
        var ground = height * 0.88f;
        for (var index = 0; index < 12; index++)
        {
            var x = (index * 179 + (int)(elapsedSeconds * 37)) % Math.Max(width, 1);
            var radius = 3 + (index % 4);
            canvas.DrawOval(new SKRect(x - radius, ground, x + radius, ground + radius * 0.55f), splashes);
        }

        using var shade = new SKPaint { Color = new SKColor(12, 22, 43, heavy ? (byte)40 : (byte)18) };
        canvas.DrawRect(new SKRect(0, 0, width, height), shade);
    }

    private static void DrawSnow(SKCanvas canvas, int width, int height, double elapsedSeconds)
    {
        using var flakes = new SKPaint { IsAntialias = true };
        for (var index = 0; index < 48; index++)
        {
            var x = (index * 113 + Math.Sin(elapsedSeconds * 0.45 + index) * 25 + width) % Math.Max(width, 1);
            var y = (index * 71 + elapsedSeconds * (24 + index % 9)) % Math.Max(height, 1);
            var size = index % 6 == 0 ? 3f : 1.7f;
            flakes.Color = new SKColor(242, 248, 255, (byte)(125 + index % 100));
            canvas.DrawCircle((float)x, (float)y, size, flakes);
        }
    }

    private static void DrawFog(SKCanvas canvas, int width, int height, double elapsedSeconds)
    {
        using var mist = new SKPaint { IsAntialias = true, Color = new SKColor(226, 236, 248, 30) };
        for (var index = 0; index < 4; index++)
        {
            var y = height * (0.46f + index * 0.1f);
            var drift = (float)(elapsedSeconds * (index % 2 == 0 ? 8 : -6));
            canvas.DrawRoundRect(
                new SKRect(-width * 0.2f + drift, y, width * 1.15f + drift, y + 10 + index * 2),
                8,
                8,
                mist);
        }
    }

    private static void DrawWind(SKCanvas canvas, int width, int height, double elapsedSeconds)
    {
        using var streaks = new SKPaint
        {
            IsAntialias = true,
            Color = new SKColor(230, 240, 255, 40),
            StrokeWidth = 1.4f,
            StrokeCap = SKStrokeCap.Round
        };
        for (var index = 0; index < 12; index++)
        {
            var y = (index * 97 + height * 0.3f) % Math.Max(height, 1);
            var x = (float)((index * 173 + elapsedSeconds * (45 + index * 2)) % Math.Max(width, 1));
            var length = 20 + index % 5 * 9;
            canvas.DrawLine(x, y, x + length, y - 2, streaks);
        }
    }

    private static void DrawLightning(SKCanvas canvas, int width, int height, double elapsedSeconds)
    {
        var cycle = (elapsedSeconds + Math.Sin(elapsedSeconds * 0.19) * 1.7) % 13;
        if (!((cycle > 0.12 && cycle < 0.34) || (cycle > 0.46 && cycle < 0.56)))
        {
            return;
        }

        using var glow = new SKPaint { Color = new SKColor(224, 237, 255, 55) };
        canvas.DrawRect(new SKRect(0, 0, width, height), glow);
        using var boltPaint = new SKPaint
        {
            IsAntialias = true,
            Color = new SKColor(245, 249, 255, 240),
            StrokeWidth = Math.Max(2, width * 0.005f),
            StrokeJoin = SKStrokeJoin.Round,
            Style = SKPaintStyle.Stroke
        };
        using var bolt = new SKPath();
        var x = width * 0.67f;
        var y = height * 0.21f;
        bolt.MoveTo(x, y);
        bolt.LineTo(x - width * 0.035f, y + height * 0.09f);
        bolt.LineTo(x + width * 0.005f, y + height * 0.085f);
        bolt.LineTo(x - width * 0.04f, y + height * 0.18f);
        canvas.DrawPath(bolt, boltPaint);
    }

    private static SkyColors GetPalette(int hour)
    {
        if (hour is >= 5 and <= 7)
        {
            return new SkyColors(SKColor.Parse("#394A83"), SKColor.Parse("#E79A79"));
        }

        if (hour is >= 8 and <= 15)
        {
            return new SkyColors(SKColor.Parse("#4A91C2"), SKColor.Parse("#C7E4F2"));
        }

        if (hour is >= 16 and <= 18)
        {
            return new SkyColors(SKColor.Parse("#E99565"), SKColor.Parse("#563E78"));
        }

        if (hour is >= 19 and <= 20)
        {
            return new SkyColors(SKColor.Parse("#344779"), SKColor.Parse("#A66C81"));
        }

        return new SkyColors(SKColor.Parse("#081426"), SKColor.Parse("#263E63"));
    }

    private readonly record struct SkyColors(SKColor Top, SKColor Bottom);
}
