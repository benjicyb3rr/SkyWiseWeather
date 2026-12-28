(() => {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const searchInput = $("#place-search");
  const suggestions = $("#suggestions");
  const searchStatus = $("#search-status");
  const notice = $("#notice");
  const weatherLayout = $(".weather-layout");
  const refreshButton = $("#refresh-button");
  const cacheKey = "skywise-web-last-weather";
  const wardrobeKey = "skywise-web-wardrobe";
  const preferencesKey = "skywise-web-preferences";
  const maxWardrobeItems = 12;
  const maxPhotoBytes = 180 * 1024;
  const defaultPreferences = {
    comfortAdjustment: 0,
    outStart: "08:00",
    outEnd: "18:00",
    commuteDepart: "",
    commuteReturn: "",
    savedPlaces: []
  };
  let preferences = readPreferences();
  let selectedWardrobePhoto = null;
  let searchTimer;
  let searchController;
  let weatherController;
  let searchSequence = 0;
  let noticeTimer;
  let activePlace = null;

  const weatherInfo = (code, isDay = true) => {
    if (code === 0) return { text: "Clear sky", icon: isDay ? "☀" : "☾", kind: "clear" };
    if (code === 1) return { text: "Mostly clear", icon: isDay ? "🌤" : "☾", kind: "clear" };
    if (code === 2) return { text: "Partly cloudy", icon: "⛅", kind: "cloud" };
    if (code === 3) return { text: "Overcast", icon: "☁", kind: "cloud" };
    if (code === 45 || code === 48) return { text: "Foggy", icon: "≋", kind: "fog" };
    if ([51, 53, 55, 56, 57].includes(code)) return { text: "Drizzle", icon: "🌦", kind: "rain" };
    if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { text: "Rain", icon: "🌧", kind: "rain" };
    if ([71, 73, 75, 77, 85, 86].includes(code)) return { text: "Snow", icon: "❄", kind: "snow" };
    if ([95, 96, 99].includes(code)) return { text: "Thunderstorm", icon: "⛈", kind: "storm" };
    return { text: "Changeable", icon: "☁", kind: "cloud" };
  };

  const rounded = (value) => Math.round(Number(value) || 0);
  const celsius = (value) => `${rounded(value)}°`;
  const hourLabel = (value) => {
    const [hour, minute] = (value.slice(11, 16) || "00:00").split(":").map(Number);
    return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""} ${hour >= 12 ? "PM" : "AM"}`;
  };
  const dayLabel = (value, index) => {
    if (index === 0) return "Today";
    if (index === 1) return "Tomorrow";
    return new Date(`${value}T12:00:00Z`).toLocaleDateString([], { weekday: "short", timeZone: "UTC" });
  };

  function showNotice(message) {
    notice.textContent = message;
    notice.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { notice.hidden = true; }, 4800);
  }

  function isRainHour(hourly, index) {
    const code = hourly.weather_code?.[index];
    const probability = hourly.precipitation_probability?.[index];
    return (Number.isFinite(probability) && probability >= 40) ||
      [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(code);
  }

  function renderDayPlanning(data) {
    const hourly = data.hourly || {};
    const times = hourly.time || [];
    const currentTime = data.current?.time || "";
    const upcoming = times.map((time, index) => ({ time, index }))
      .filter((entry) => entry.time >= currentTime)
      .slice(0, 24);
    const activity = $("#activity-type").value.trim();
    const activityText = activity.toLocaleLowerCase();
    const isLaundry = /\b(laundry|wash clothes|washing clothes|dry clothes|drying clothes)\b/.test(activityText);
    const isActive = /\b(run|running|jog|jogging|walk|walking|hike|hiking|bike|biking|cycle|cycling|workout|exercise)\b/.test(activityText);
    const isSunnyOuting = /\b(picnic|beach|garden|gardening|sunbathe|photography|photoshoot|barbecue|bbq)\b/.test(activityText);
    const idealTemperature = isSunnyOuting ? 22 : isActive ? 17 : 20;
    const ranked = upcoming.map(({ time, index }) => {
      const temperature = hourly.temperature_2m?.[index] ?? 15;
      const rain = hourly.precipitation_probability?.[index] ?? 0;
      const wind = hourly.wind_speed_10m?.[index] ?? 0;
      const uv = hourly.uv_index?.[index] ?? 0;
      const windPreference = isLaundry ? Math.min(wind, 25) * 0.9 : -wind * (isActive ? 0.8 : 0.5);
      const sunshinePreference = isLaundry ? Math.min(uv, 5) * 1.5 : isSunnyOuting ? Math.min(uv, 5) * 0.5 : 0;
      const temperaturePenalty = Math.abs(temperature - idealTemperature);
      const score = -rain * (isLaundry ? 1.4 : 1) + windPreference -
        temperaturePenalty * (isLaundry ? 0.25 : 1.2) - Math.max(0, uv - 5) * 2 + sunshinePreference;
      return { time, index, temperature, rain, wind, uv, score };
    }).sort((a, b) => b.score - a.score).slice(0, 3);
    const bestTimes = $("#best-times");
    bestTimes.replaceChildren();
    if (!activity) {
      bestTimes.textContent = "Enter a plan to see the best weather windows.";
    } else if (!ranked.length) {
      bestTimes.textContent = "The provider has no upcoming hourly forecast for this place.";
    } else {
      const list = document.createElement("ul");
      list.className = "best-time-list";
      const best = ranked[0];
      const bestHour = Number(best.time.slice(11, 13));
      const bestCondition = weatherInfo(hourly.weather_code?.[best.index] ?? 2, bestHour >= 6 && bestHour < 18);
      const recommendation = document.createElement("p");
      recommendation.className = "best-time-recommendation";
      recommendation.textContent = `Best time for ${activity}: ${hourLabel(best.time)} — ${bestCondition.text}, ${celsius(best.temperature)}, ${best.rain}% rain, wind ${Math.round(best.wind)} km/h.`;
      ranked.forEach((slot) => {
        const item = document.createElement("li");
        const time = document.createElement("strong");
        time.textContent = hourLabel(slot.time);
        const detail = document.createElement("span");
        const hour = Number(slot.time.slice(11, 13));
        const condition = weatherInfo(hourly.weather_code?.[slot.index] ?? 2, hour >= 6 && hour < 18);
        detail.textContent = `${condition.text} · ${celsius(slot.temperature)} · ${slot.rain}% rain · wind ${Math.round(slot.wind)} km/h · UV ${slot.uv.toFixed(1)}`;
        item.append(time, detail);
        list.append(item);
      });
      bestTimes.append(recommendation, list);
    }

    const currentCode = data.current?.weather_code;
    const activeRain = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(currentCode);
    const nextRain = times.findIndex((time, index) => time >= currentTime && isRainHour(hourly, index));
    let rainMessage;
    if (activeRain) {
      rainMessage = "Rain is already occurring or forecast in the current hour.";
    } else if (nextRain >= 0) {
      const distance = Math.max(0, Math.round((new Date(`${times[nextRain]}:00Z`) - new Date(`${currentTime}:00Z`)) / 3600000));
      const when = hourLabel(times[nextRain]);
      const day = times[nextRain].slice(0, 10) === currentTime.slice(0, 10)
        ? ""
        : ` on ${new Date(`${times[nextRain].slice(0, 10)}T12:00:00Z`).toLocaleDateString([], { weekday: "short", timeZone: "UTC" })}`;
      const probability = hourly.precipitation_probability?.[nextRain];
      const codeIndicatesRain = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]
        .includes(hourly.weather_code?.[nextRain]);
      const probabilityText = Number.isFinite(probability)
        ? probability === 0 && codeIndicatesRain
          ? "; the condition code indicates rain, but the reported chance is 0%"
          : `; chance ${probability}%`
        : "";
      rainMessage = `Rain is indicated around ${when}${day}${distance ? ` (about ${distance} hours from now)` : ""}${probabilityText}. Hourly data can’t pinpoint the exact start.`;
    } else {
      rainMessage = "No rain is indicated in the available hourly forecast.";
    }
    $("#rain-countdown").textContent = rainMessage;
    renderCommute(data);
  }

  function renderCommute(data) {
    const results = $("#commute-results");
    const hours = data.hourly || {};
    const times = hours.time || [];
    const today = data.current?.time?.slice(0, 10);
    const plans = [
      ["Departure", preferences.commuteDepart],
      ["Return", preferences.commuteReturn]
    ].filter(([, time]) => time);
    results.replaceChildren();
    if (!plans.length) {
      results.textContent = "Set your leave and return times to see the closest forecast hour.";
      return;
    }
    plans.forEach(([label, time]) => {
      const [hourText, minuteText] = time.split(":");
      const roundedHour = Number(hourText) + (Number(minuteText) >= 30 ? 1 : 0);
      const targetHour = roundedHour % 24;
      const targetDate = roundedHour >= 24 ? addDays(today, 1) : today;
      const target = `${targetDate}T${String(targetHour).padStart(2, "0")}:00`;
      const index = times.findIndex((value) => value === target);
      const line = document.createElement("p");
      if (index < 0) {
        line.textContent = `${label} ${time} — weather for that hour isn’t in the available forecast.`;
      } else {
        const condition = weatherInfo(hours.weather_code?.[index] ?? 0, targetHour >= 6 && targetHour < 18);
        line.textContent = `${label} around ${hourLabel(target)} — ${condition.text}, ${celsius(hours.temperature_2m?.[index])}, ${hours.precipitation_probability?.[index] ?? 0}% rain, wind ${Math.round(hours.wind_speed_10m?.[index] ?? 0)} km/h.`;
      }
      results.append(line);
    });
  }

  function initializeDayPlanning() {
    $("#commute-depart").value = preferences.commuteDepart;
    $("#commute-return").value = preferences.commuteReturn;
    const activityInput = $("#activity-type");
    let activityTimer;
    activityInput.addEventListener("input", () => {
      const activity = activityInput.value.trim();
      $("#activity-summary").textContent = activity
        ? `Best weather windows for ${activity}`
        : "Enter a plan to see the best weather windows.";
      clearTimeout(activityTimer);
      activityTimer = setTimeout(() => {
        if (activeWeather) renderDayPlanning({ current: activeWeather.weather, hourly: activeWeather.hourly });
      }, 300);
    });
    $("#commute-save").addEventListener("click", () => {
      preferences.commuteDepart = $("#commute-depart").value;
      preferences.commuteReturn = $("#commute-return").value;
      if (savePreferences() && activeWeather) {
        renderDayPlanning({ current: activeWeather.weather, hourly: activeWeather.hourly }, activePlace);
      }
    });
  }

  function uvLabel(value) {
    if (value < 3) return "Low";
    if (value < 6) return "Moderate";
    if (value < 8) return "High";
    if (value < 11) return "Very high";
    return "Extreme";
  }

  function readPreferences() {
    try {
      const saved = JSON.parse(localStorage.getItem(preferencesKey) || "{}");
      return {
        ...defaultPreferences,
        ...saved,
        savedPlaces: Array.isArray(saved.savedPlaces) ? saved.savedPlaces.slice(0, 3) : []
      };
    } catch (error) {
      console.error("Could not read saved preferences:", error);
      return { ...defaultPreferences };
    }
  }

  function savePreferences() {
    try {
      localStorage.setItem(preferencesKey, JSON.stringify(preferences));
      return true;
    } catch (error) {
      console.error("Could not save preferences:", error);
      showNotice("Your preference couldn’t be saved in this browser.");
      return false;
    }
  }

  function outfitFor(weather) {
    const code = weather.weather_code;
    const temp = weather.apparent_temperature;
    const rain = weather.rain_chance;
    const wind = weather.wind_speed_10m;
    const uv = weather.uv_index;
    let advice;
    let items;

    if ([95, 96, 99].includes(code)) {
      advice = "Stormy skies: go for waterproof layers and a sturdy umbrella.";
      items = [["☂", "Umbrella"], ["🧥", "Rain jacket"], ["🥾", "Boots"]];
    } else if ([71, 73, 75, 77, 85, 86].includes(code)) {
      advice = "Snowy out: bundle up with a warm coat, scarf, and grippy boots.";
      items = [["🧥", "Warm coat"], ["🧣", "Scarf"], ["🥾", "Boots"], ["🧤", "Gloves"]];
    } else if (rain >= 45 || weather.precipitation >= 0.1 || [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
      advice = "Rain is likely: bring an umbrella and a waterproof jacket.";
      items = [["☂", "Umbrella"], ["🧥", "Waterproof jacket"], ["🥾", "Waterproof shoes"]];
    } else if (temp <= 3) {
      advice = "Very chilly: layer up with a warm coat, scarf, and hat.";
      items = [["🧥", "Warm coat"], ["🧣", "Scarf"], ["🧢", "Hat"], ["🧤", "Gloves"]];
    } else if (temp <= 10) {
      advice = "Chilly feel: a jacket and an extra layer will keep you comfortable.";
      items = [["🧥", "Jacket"], ["🧣", "Extra layer"]];
    } else if (weather.temperature_2m >= 30 || (weather.temperature_2m >= 25 && uv >= 6)) {
      advice = "Hot and bright: wear light clothes, sunscreen, and carry water.";
      items = [["👕", "Light clothes"], ["🕶", "Sunglasses"], ["🧢", "Sun hat"], ["🧴", "Sunscreen"]];
    } else if (uv >= 6) {
      advice = "Comfortable, but the sun is strong: add sunglasses and sunscreen.";
      items = [["👕", "Light layer"], ["🕶", "Sunglasses"], ["🧴", "Sunscreen"]];
    } else {
      advice = "Comfortable conditions: everyday layers should feel just right.";
      items = [["👕", "Everyday layers"], ["🧢", "Optional cap"]];
    }

    if (wind >= 35 && !items.some((item) => item[1] === "Wind layer")) {
      items.push(["🧥", "Wind layer"]);
    }
    return { advice, items };
  }

  function readWardrobe() {
    try {
      const items = JSON.parse(localStorage.getItem(wardrobeKey) || "[]");
      return Array.isArray(items) ? items.filter((item) =>
        typeof item?.id === "string" &&
        typeof item?.name === "string" &&
        typeof item?.photo === "string" &&
        item.photo.startsWith("data:image/jpeg;base64,") &&
        ["outerwear", "top", "bottom", "shoes", "accessory"].includes(item.category)
      ) : [];
    } catch (error) {
      console.error("Could not read the saved wardrobe:", error);
      showNotice("Your saved wardrobe couldn’t be read in this browser.");
      return [];
    }
  }

  function writeWardrobe(items) {
    try {
      localStorage.setItem(wardrobeKey, JSON.stringify(items));
      return true;
    } catch (error) {
      console.error("Could not save the wardrobe:", error);
      showNotice("The wardrobe couldn’t be saved. Try removing an item or freeing browser storage.");
      return false;
    }
  }

  function renderWardrobe() {
    const items = readWardrobe();
    const grid = $("#wardrobe-grid");
    grid.replaceChildren();
    $("#wardrobe-hint").textContent = items.length
      ? `${items.length} of ${maxWardrobeItems} pieces saved on this device. Add one item per photo for better outfit picks.`
      : "Add a photo of a clothing item, then tag its type and warmth so suggestions can pick pieces you own. Photos stay in this browser.";
    $("#wardrobe-add").disabled = items.length >= maxWardrobeItems;
    $("#wardrobe-add").setAttribute("aria-label", items.length >= maxWardrobeItems ? "Wardrobe is full" : "Add a clothing photo");

    items.forEach((item) => {
      const card = document.createElement("article");
      card.className = "wardrobe-item";
      const image = document.createElement("img");
      image.src = item.photo;
      image.alt = "";
      image.loading = "lazy";
      const details = document.createElement("div");
      details.className = "wardrobe-item-details";
      const name = document.createElement("strong");
      name.textContent = item.name;
      const meta = document.createElement("span");
      const category = {
        outerwear: "Jacket / coat",
        top: "Top / sweater",
        bottom: "Trousers / skirt",
        shoes: "Shoes / boots",
        accessory: "Accessory"
      }[item.category];
      meta.textContent = `${category} · ${["", "Light", "Medium", "Warm"][item.warmth] || "Medium"}${item.waterproof ? " · Waterproof" : ""}`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "wardrobe-remove";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${item.name} from your wardrobe`);
      remove.addEventListener("click", () => {
        if (writeWardrobe(readWardrobe().filter((saved) => saved.id !== item.id))) {
          renderWardrobe();
          if (activeWeather) renderOutfit(activeWeather.weather, activeWeather.daily, activeWeather.zone);
        }
      });
      details.append(name, meta, remove);
      card.append(image, details);
      grid.append(card);
    });
    return items;
  }

  function findWardrobeMatch(suggestion, weather, items, used) {
    const label = suggestion[1].toLowerCase();
    let category = "top";
    let keywords = [];
    if (label.includes("umbrella")) {
      category = "accessory";
      keywords = ["umbrella"];
    } else if (/jacket|coat|wind layer/.test(label)) {
      category = "outerwear";
    } else if (/boot|shoe/.test(label)) {
      category = "shoes";
    } else if (/scarf|glove|hat|cap|sunglass/.test(label)) {
      category = "accessory";
      keywords = label.includes("sunglass") ? ["sunglass", "glasses"] :
        label.includes("scarf") ? ["scarf"] :
          label.includes("glove") ? ["glove"] : ["hat", "cap"];
    }

    const code = weather.weather_code;
    const wetWeather = weather.rain_chance >= 45 || weather.precipitation >= 0.1 ||
      [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99].includes(code);
    const needsWaterproof = wetWeather && ["outerwear", "shoes"].includes(category);
    const desiredWarmth = weather.apparent_temperature <= 3 ? 3 :
      weather.apparent_temperature <= 10 ? 2 : 1;
    return items
      .filter((item) => item.category === category && !used.has(item.id))
      .filter((item) => !needsWaterproof || item.waterproof)
      .filter((item) => !keywords.length || keywords.some((word) => item.name.toLowerCase().includes(word)))
      .sort((a, b) => Math.abs(Number(a.warmth) - desiredWarmth) - Math.abs(Number(b.warmth) - desiredWarmth))[0];
  }

  let activeWeather = null;

  function renderOutfit(weather, daily, placeTimeZone) {
    const hourly = activeWeather?.hourly;
    const today = activeWeather?.today;
    const start = $("#out-start").value || preferences.outStart;
    const end = $("#out-end").value || preferences.outEnd;
    const endDate = end <= start ? addDays(today, 1) : today;
    const from = `${today}T${start}:00`;
    const until = `${endDate}T${end}:00`;
    const period = (hourly?.time || []).reduce((items, time, index) => {
      if (time >= from && time <= until) items.push(index);
      return items;
    }, []);
    const readings = period.map((index) => hourly.temperature_2m?.[index]).filter(Number.isFinite);
    const coldest = readings.length ? Math.min(...readings) : weather.apparent_temperature;
    const warmest = readings.length ? Math.max(...readings) : weather.apparent_temperature;
    const selectedWeather = period.length ? {
      ...weather,
      temperature_2m: readings.length ? readings.reduce((sum, value) => sum + value, 0) / readings.length : weather.temperature_2m,
      apparent_temperature: coldest + Number(preferences.comfortAdjustment || 0),
      rain_chance: Math.max(...period.map((index) => hourly.precipitation_probability?.[index] || 0)),
      wind_speed_10m: Math.max(...period.map((index) => hourly.wind_speed_10m?.[index] || 0)),
      uv_index: Math.max(...period.map((index) => hourly.uv_index?.[index] || 0)),
      weather_code: period.map((index) => hourly.weather_code?.[index] || 0)
        .find((code) => [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99].includes(code)) ?? weather.weather_code
    } : {
      ...weather,
      apparent_temperature: weather.apparent_temperature + Number(preferences.comfortAdjustment || 0)
    };
    const outfit = outfitFor(selectedWeather);
    if (readings.length > 1 && warmest - coldest >= 5 &&
        !outfit.items.some((item) => item[1].toLowerCase().includes("layer"))) {
      outfit.items.push(["🧥", "Removable layer"]);
    }
    $("#outfit-advice").textContent = outfit.advice;
    $("#day-out-advice").textContent = period.length
      ? `${period.length} forecast hours, ${start}–${end}. Feels-like temperatures range from ${celsius(coldest + Number(preferences.comfortAdjustment || 0))} to ${celsius(warmest + Number(preferences.comfortAdjustment || 0))}${warmest - coldest >= 5 ? "; bring a removable layer for later changes." : "."}`
      : "Hourly details aren’t available for that time range; this suggestion uses current conditions.";
    const wardrobe = readWardrobe();
    const used = new Set();
    $("#outfit-chips").replaceChildren(...outfit.items.map(([icon, label]) => {
      const chip = document.createElement("span");
      chip.className = "outfit-chip";
      const match = findWardrobeMatch([icon, label], selectedWeather, wardrobe, used);
      if (match) {
        used.add(match.id);
        const image = document.createElement("img");
        image.className = "outfit-item-photo";
        image.src = match.photo;
        image.alt = "";
        const itemName = document.createElement("span");
        itemName.className = "outfit-item-name";
        itemName.textContent = match.name;
        chip.append(image, itemName);
      } else {
        const emoji = document.createElement("span");
        emoji.textContent = icon;
        chip.append(emoji, document.createTextNode(label));
      }
      return chip;
    }));

    const tomorrowIndex = daily?.time?.findIndex((date) => date > today) ?? -1;
    if (!daily || tomorrowIndex < 0) {
      $("#tomorrow").lastElementChild.textContent = "Tomorrow’s outfit preview isn’t available yet.";
      return;
    }

    const tomorrowCode = daily.weather_code[tomorrowIndex];
    const tomorrowAdvice = outfitFor({
      temperature_2m: (daily.temperature_2m_max[tomorrowIndex] + daily.temperature_2m_min[tomorrowIndex]) / 2,
      apparent_temperature: (daily.temperature_2m_max[tomorrowIndex] + daily.temperature_2m_min[tomorrowIndex]) / 2,
      rain_chance: [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(tomorrowCode) ? 75 : 0,
      precipitation: 0,
      wind_speed_10m: 0,
      rain_chance: daily.precipitation_probability_max?.[tomorrowIndex] || 0,
      uv_index: daily.uv_index_max[tomorrowIndex],
      weather_code: tomorrowCode
    });
    const tomorrowDate = new Date(`${daily.time[tomorrowIndex]}T12:00:00Z`).toLocaleDateString([], { weekday: "short", timeZone: "UTC" });
    const tomorrowItem = tomorrowAdvice.items[0];
    const tomorrowMatch = findWardrobeMatch(tomorrowItem, {
      ...weather,
      apparent_temperature: (daily.temperature_2m_max[tomorrowIndex] + daily.temperature_2m_min[tomorrowIndex]) / 2,
      temperature_2m: (daily.temperature_2m_max[tomorrowIndex] + daily.temperature_2m_min[tomorrowIndex]) / 2,
      rain_chance: daily.precipitation_probability_max?.[tomorrowIndex] || 0,
      weather_code: tomorrowCode
    }, wardrobe, new Set());
    $("#tomorrow").lastElementChild.textContent = `${tomorrowDate} · ${tomorrowMatch ? `Try your ${tomorrowMatch.name}. ` : ""}${tomorrowAdvice.advice}`;
    $("#tomorrow").title = placeTimeZone;
  }

  function addDays(date, days) {
    if (!date) return "";
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
  }

  function renderForecast(data, place, fromCache = false, airQuality = null) {
    const current = data.current;
    const hourly = data.hourly;
    const daily = data.daily;
    const zone = data.timezone || "UTC";
    const condition = weatherInfo(current.weather_code, current.is_day === 1);
    document.body.dataset.weather = condition.kind;
    document.body.dataset.day = current.is_day === 1 ? "day" : "night";
    document.dispatchEvent(new Event("skywise-weather-change"));
    const now = new Date();
    const placeTime = new Intl.DateTimeFormat([], {
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone
    }).format(now);
    const placeDate = new Intl.DateTimeFormat([], {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: zone
    }).format(now);
    const hourlyTime = hourly.time || [];
    let hourIndex = hourlyTime.findIndex((value) => value >= current.time);
    if (hourIndex < 0) hourIndex = 0;

    const weather = {
      ...current,
      rain_chance: hourly.precipitation_probability?.[hourIndex] || 0,
      uv_index: hourly.uv_index?.[hourIndex] || 0
    };
    activeWeather = { weather, daily, zone, hourly, today: current.time.slice(0, 10) };

    $("#place-name").textContent = place.name;
    $("#place-meta").replaceChildren(
      document.createTextNode([place.admin1, place.country].filter(Boolean).join(", ") || "Your location"),
      document.createTextNode(" · "),
      Object.assign(document.createElement("time"), { id: "local-time", textContent: `${placeTime} local · ${placeDate}` })
    );
    $("#temperature").textContent = rounded(current.temperature_2m);
    $("#condition").textContent = condition.text;
    $("#feels-like").textContent = `Feels like ${celsius(current.apparent_temperature)}`;
    $("#current-icon").textContent = condition.icon;
    $("#current-icon").setAttribute("aria-label", condition.text);
    $("#current-icon").dataset.condition = condition.kind;
    $("#wind").textContent = `${Math.round(current.wind_speed_10m)} km/h`;
    $("#humidity").textContent = `${current.relative_humidity_2m}%`;
    $("#rain-chance").textContent = `${weather.rain_chance}%`;
    $("#uv").textContent = `${weather.uv_index.toFixed(1)} · ${uvLabel(weather.uv_index)}`;

    const hourlyItems = hourlyTime.slice(hourIndex, hourIndex + 12).map((time, index) => {
      const i = hourIndex + index;
      const forecastHour = Number(time.slice(11, 13));
      const info = weatherInfo(hourly.weather_code?.[i] ?? 2, forecastHour >= 6 && forecastHour < 18);
      return `<div class="hour-item">
        <span class="hour-time">${i === hourIndex ? "Now" : hourLabel(time)}</span>
        <span class="hour-icon" aria-label="${info.text}">${info.icon}</span>
        <strong class="hour-temp">${celsius(hourly.temperature_2m?.[i])}</strong>
        <span class="hour-rain">${hourly.precipitation_probability?.[i] ? `${hourly.precipitation_probability[i]}% rain` : "&nbsp;"}</span>
      </div>`;
    });
    $("#hourly-list").innerHTML = hourlyItems.length
      ? hourlyItems.join("")
      : '<div class="forecast-placeholder">Hourly forecast is not available right now.</div>';

    const today = current.time.slice(0, 10);
    const days = (daily.time || []).reduce((items, date, index) => {
      if (date < today) return items;
      const dayIndex = items.length;
      const info = weatherInfo(daily.weather_code[index]);
      items.push(`<div class="day-row">
        <span class="day-name">${dayLabel(date, dayIndex)}</span>
        <span class="day-icon" aria-label="${info.text}">${info.icon}</span>
        <span class="day-rain">${daily.precipitation_probability_max?.[index] ? `${daily.precipitation_probability_max[index]}%` : ""}</span>
        <span class="day-temperatures">${celsius(daily.temperature_2m_max[index])}<span>${celsius(daily.temperature_2m_min[index])}</span></span>
      </div>`);
      return items;
    }, []);
    $("#daily-list").innerHTML = days.length
      ? days.join("")
      : '<div class="forecast-placeholder">Daily forecast is not available right now.</div>';

    renderOutfit(weather, daily, zone);
    renderDayPlanning(data, place);
    renderDaySummary(data, place);
    renderHealth(airQuality, data);
    renderSavedPlaces(weather, place);
    weatherLayout.classList.remove("is-loading");
    if (fromCache) showNotice("You’re offline. Showing your last saved forecast.");
  }

  function renderDaySummary(data, place) {
    const current = data.current;
    const daily = data.daily || {};
    const today = current.time?.slice(0, 10);
    const todayIndex = daily.time?.findIndex((date) => date === today) ?? -1;
    const yesterdayIndex = daily.time?.findIndex((date) => date < today) ?? -1;
    const location = place.name || "Today";
    if (todayIndex < 0) {
      $("#day-summary").textContent = `${location}: ${weatherInfo(current.weather_code, current.is_day === 1).text}, ${celsius(current.temperature_2m)} now; today’s full forecast isn’t available.`;
      return;
    }

    const high = daily.temperature_2m_max?.[todayIndex];
    const low = daily.temperature_2m_min?.[todayIndex];
    const rain = daily.precipitation_probability_max?.[todayIndex];
    const uv = daily.uv_index_max?.[todayIndex];
    let comparison = "Yesterday’s comparison isn’t available.";
    if (yesterdayIndex >= 0 && Number.isFinite(high) && Number.isFinite(daily.temperature_2m_max?.[yesterdayIndex])) {
      const difference = Math.round(high - daily.temperature_2m_max[yesterdayIndex]);
      comparison = difference > 0
        ? `Warmer than yesterday by about ${difference}°.`
        : difference < 0
          ? `Cooler than yesterday by about ${Math.abs(difference)}°.`
          : "About the same high as yesterday.";
    }
    const rainSummary = Number.isFinite(rain) && rain >= 40 ? ` Rain may reach ${rain}%.` : " Little or no rain is forecast.";
    const uvSummary = Number.isFinite(uv) ? ` UV peaks near ${uv.toFixed(1)} (${uvLabel(uv)}).` : "";
    $("#day-summary").textContent = `${location}: ${comparison} ${weatherInfo(daily.weather_code?.[todayIndex] ?? current.weather_code).text}, with a high near ${celsius(high)} and a low near ${celsius(low)}.${rainSummary}${uvSummary}`;
  }

  function renderHealth(airQuality, forecast) {
    const hourly = forecast.hourly || {};
    const currentTime = forecast.current?.time || "";
    const index = (airQuality?.hourly?.time || []).findIndex((time) => time >= currentTime);
    const healthHourly = airQuality?.hourly;
    const valueAt = (key) => index >= 0 && Number.isFinite(healthHourly?.[key]?.[index])
      ? healthHourly[key][index]
      : null;
    const uvIndex = (hourly.time || []).findIndex((time) => time >= currentTime);
    const uv = uvIndex >= 0 ? hourly.uv_index?.[uvIndex] : null;
    $("#health-uv").textContent = Number.isFinite(uv) ? `${uv.toFixed(1)} · ${uvLabel(uv)}` : "Not available";

    const aqi = valueAt("us_aqi");
    const airLabel = aqi === null ? "Not available" :
      `${Math.round(aqi)} · ${aqi <= 50 ? "Good" : aqi <= 100 ? "Moderate" : aqi <= 150 ? "Sensitive groups" : aqi <= 200 ? "Unhealthy" : "Very unhealthy"}`;
    $("#health-air").textContent = airLabel;
    const pm = valueAt("pm2_5");
    $("#health-pm").textContent = pm === null ? "Not available" : `${pm.toFixed(1)} µg/m³`;
    const pollenValues = [
      ["Birch", valueAt("birch_pollen")],
      ["Grass", valueAt("grass_pollen")]
    ].filter(([, value]) => value !== null);
    $("#health-pollen").textContent = pollenValues.length
      ? pollenValues.map(([name, value]) => `${name} ${Number(value).toFixed(1)}`).join(" · ")
      : "Not available";
  }

  async function loadAirQuality(place, signal, forecast) {
    const url = new URL("https://air-quality-api.open-meteo.com/v1/air-quality");
    url.search = new URLSearchParams({
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      hourly: "us_aqi,pm2_5,birch_pollen,grass_pollen",
      forecast_days: "1",
      timezone: "auto"
    });
    const response = await fetch(url, { signal, cache: "no-store" });
    if (!response.ok) throw new Error(`Air-quality request returned ${response.status}.`);
    const data = await response.json();
    if (activePlace?.latitude === place.latitude && activePlace?.longitude === place.longitude) {
      renderHealth(data, forecast);
    }
    const cached = readCache(place);
    if (cached) {
      cached.airQuality = data;
      try {
        localStorage.setItem(cacheKey, JSON.stringify(cached));
      } catch (error) {
        console.error("Could not cache air-quality data:", error);
      }
    }
    return data;
  }

  let savedPlaceSequence = 0;

  function createPlaceComparison(label, place, data, unavailable = false) {
    const card = document.createElement("article");
    card.className = "saved-place";
    const name = document.createElement("strong");
    name.textContent = label;
    const location = document.createElement("span");
    location.className = "saved-place-name";
    location.textContent = place.name;
    const details = document.createElement("p");
    if (unavailable || !data?.current) {
      details.textContent = "Weather comparison unavailable right now.";
    } else {
      const current = data.current;
      const hourIndex = (data.hourly?.time || []).findIndex((time) => time >= current.time);
      const rain = hourIndex >= 0 ? data.hourly.precipitation_probability?.[hourIndex] : null;
      const condition = weatherInfo(current.weather_code, current.is_day === 1).text;
      details.textContent = `${condition} · ${celsius(current.temperature_2m)} · ${Number.isFinite(rain) ? `${rain}% rain` : "Rain chance not available"} · wind ${Math.round(current.wind_speed_10m)} km/h`;
    }
    card.append(name, location, details);
    return card;
  }

  async function renderSavedPlaces(currentWeather, currentPlace) {
    const sequence = ++savedPlaceSequence;
    const container = $("#saved-place-list");
    container.replaceChildren();
    const savedPlaces = preferences.savedPlaces.filter((place) =>
      place && ["home", "work", "family"].includes(place.label) &&
      Number.isFinite(place.latitude) && Number.isFinite(place.longitude) &&
      typeof place.name === "string"
    );
    const currentLabel = savedPlaces.find((place) =>
      place.latitude === currentPlace.latitude && place.longitude === currentPlace.longitude
    )?.label || "Here";
    container.append(createPlaceComparison(currentLabel, currentPlace, {
      current: currentWeather,
      hourly: activeWeather?.hourly
    }));
    if (!savedPlaces.length) {
      const hint = document.createElement("p");
      hint.className = "quiet-status";
      hint.textContent = "Save this forecast as Home, Work, or Family to compare it here.";
      container.append(hint);
      return;
    }

    const otherPlaces = savedPlaces.filter((place) =>
      place.latitude !== currentPlace.latitude || place.longitude !== currentPlace.longitude
    );
    const comparisons = await Promise.all(otherPlaces.map(async (place) => {
      if (place.latitude === currentPlace.latitude && place.longitude === currentPlace.longitude) {
        return { place, data: { current: currentWeather, hourly: activeWeather?.hourly } };
      }
      try {
        const url = new URL("https://api.open-meteo.com/v1/forecast");
        url.search = new URLSearchParams({
          latitude: String(place.latitude),
          longitude: String(place.longitude),
          current: "temperature_2m,apparent_temperature,is_day,weather_code,wind_speed_10m",
          hourly: "precipitation_probability",
          forecast_days: "1",
          timezone: "auto"
        });
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`Saved-place forecast returned ${response.status}.`);
        return { place, data: await response.json() };
      } catch (error) {
        console.error(`Could not load saved-place weather for ${place.name}:`, error);
        return { place, unavailable: true };
      }
    }));
    if (sequence !== savedPlaceSequence) return;
    comparisons.forEach(({ place, data, unavailable }) => {
      container.append(createPlaceComparison(place.label, place, data, unavailable));
    });
  }

  function initializeSavedPlaces() {
    $("#save-place").addEventListener("click", () => {
      if (!activePlace) {
        showNotice("Load a place forecast before saving it.");
        return;
      }
      const label = $("#saved-place-type").value;
      const savedPlace = {
        label,
        name: activePlace.name,
        admin1: activePlace.admin1 || "",
        country: activePlace.country || "",
        latitude: activePlace.latitude,
        longitude: activePlace.longitude
      };
      preferences.savedPlaces = [
        ...preferences.savedPlaces.filter((place) => place.label !== label),
        savedPlace
      ].slice(-3);
      if (savePreferences()) {
        renderSavedPlaces(activeWeather.weather, activePlace);
        showNotice(`${savedPlace.name} saved as ${label} on this device.`);
      }
    });
  }

  async function loadWeather(place) {
    weatherController?.abort();
    const controller = new AbortController();
    weatherController = controller;
    activePlace = place;
    const { signal } = controller;
    weatherLayout.classList.add("is-loading");
    refreshButton.disabled = true;
    refreshButton.setAttribute("aria-busy", "true");
    $("#condition").textContent = "Checking the sky…";
    $("#hourly-list").innerHTML = '<div class="forecast-placeholder">Gathering the next few hours…</div>';

    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m",
      hourly: "temperature_2m,precipitation_probability,weather_code,uv_index,wind_speed_10m",
      daily: "weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,precipitation_probability_max",
      forecast_days: "10",
      past_days: "1",
      timezone: "auto"
    });

    try {
      const response = await fetch(url, { signal, cache: "no-store" });
      if (!response.ok) throw new Error(`Forecast request returned ${response.status}.`);
      const forecast = await response.json();
      renderForecast(forecast, place);
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ place, forecast, airQuality: null, savedAt: Date.now() }));
      } catch (error) {
        console.error("Could not save the offline forecast:", error);
        showNotice("Forecast loaded, but this browser couldn’t save an offline copy.");
      }
      loadAirQuality(place, signal, forecast).catch((error) => {
        if (error.name === "AbortError") return;
        console.error("Could not load air-quality data:", error);
        if (activePlace?.latitude === place.latitude && activePlace?.longitude === place.longitude) {
          renderHealth(null, forecast);
        }
      });
    } catch (error) {
      if (error.name === "AbortError") return;
      console.error("Could not load forecast:", error);
      const cached = readCache(place);
      if (cached) {
        renderForecast(cached.forecast, cached.place, true, cached.airQuality || null);
      } else {
        weatherLayout.classList.remove("is-loading");
        $("#condition").textContent = "Forecast unavailable";
        $("#hourly-list").innerHTML = '<div class="forecast-placeholder">Try again when your connection is back.</div>';
        showNotice("We couldn’t load weather for this place. Check your connection and try again.");
      }
    } finally {
      if (weatherController === controller) {
        weatherController = null;
        weatherLayout.classList.remove("is-loading");
        refreshButton.disabled = !activePlace;
        refreshButton.removeAttribute("aria-busy");
      }
    }
  }

  function readCache(place) {
    try {
      const value = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (!value?.forecast?.current || !value?.place) return null;
      if (place && (value.place.latitude !== place.latitude || value.place.longitude !== place.longitude)) return null;
      return value;
    } catch {
      return null;
    }
  }

  async function searchPlaces(query) {
    const sequence = ++searchSequence;
    searchController?.abort();
    searchController = null;
    const trimmed = query.trim();
    searchStatus.textContent = "";
    if (trimmed.length < 2) {
      suggestions.hidden = true;
      searchInput.setAttribute("aria-expanded", "false");
      suggestions.replaceChildren();
      return;
    }

    searchStatus.textContent = "Finding places…";
    const controller = new AbortController();
    searchController = controller;
    try {
      const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
      url.search = new URLSearchParams({ name: trimmed, count: "7", language: "en", format: "json" });
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`Place search returned ${response.status}.`);
      const data = await response.json();
      if (sequence !== searchSequence) return;
      const places = data.results || [];
      suggestions.replaceChildren(...places.map((place) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "suggestion";
        button.setAttribute("role", "option");
        button.setAttribute("aria-selected", "false");
        button.innerHTML = `<span class="suggestion-pin" aria-hidden="true">⌖</span><span><strong></strong><small></small></span>`;
        button.querySelector("strong").textContent = place.name;
        button.querySelector("small").textContent = [place.admin1, place.country].filter(Boolean).join(", ");
        button.addEventListener("click", () => selectPlace(place));
        return button;
      }));
      suggestions.hidden = places.length === 0;
      searchInput.setAttribute("aria-expanded", String(places.length > 0));
      searchStatus.textContent = places.length ? "" : "No places found. Try a nearby city or a longer name.";
    } catch (error) {
      if (error.name === "AbortError") return;
      console.error("Place search failed:", error);
      if (sequence === searchSequence) {
        suggestions.hidden = true;
        searchInput.setAttribute("aria-expanded", "false");
        searchStatus.textContent = "Search needs an internet connection. Try again shortly.";
      }
    }
  }

  function selectPlace(place) {
    const selected = {
      name: place.name,
      admin1: place.admin1,
      country: place.country,
      latitude: place.latitude,
      longitude: place.longitude
    };
    searchInput.value = "";
    searchStatus.textContent = "";
    suggestions.hidden = true;
    suggestions.replaceChildren();
    loadWeather(selected);
  }

  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => searchPlaces(searchInput.value), 260);
  });

  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      suggestions.hidden = true;
      searchInput.setAttribute("aria-expanded", "false");
      searchStatus.textContent = "";
    }
    if (event.key === "Enter" && !suggestions.hidden) {
      const first = suggestions.querySelector(".suggestion");
      if (first) {
        event.preventDefault();
        first.click();
      }
    }
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest(".search-wrap")) {
      suggestions.hidden = true;
      searchInput.setAttribute("aria-expanded", "false");
    }
  });

  refreshButton.addEventListener("click", () => {
    if (activePlace) loadWeather(activePlace);
  });

  $("#location-button").addEventListener("click", () => {
    if (!navigator.geolocation) {
      showNotice("Location isn’t available in this browser. Search for a place instead.");
      return;
    }
    showNotice("Finding your location…");
    navigator.geolocation.getCurrentPosition(async (position) => {
      const { latitude, longitude } = position.coords;
      const place = { name: "My location", latitude, longitude, admin1: "", country: "" };
      try {
        const url = new URL("https://geocoding-api.open-meteo.com/v1/reverse");
        url.search = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), language: "en", format: "json" });
        const response = await fetch(url);
        if (response.ok) {
          const result = (await response.json()).results?.[0];
          if (result) Object.assign(place, { name: result.name, admin1: result.admin1 || "", country: result.country || "" });
        }
      } catch (error) {
        console.warn("Could not look up the location name:", error);
      }
      notice.hidden = true;
      loadWeather(place);
    }, (error) => {
      const message = error.code === 1
        ? "Location permission is off. Allow it in your browser settings, or search for a place."
        : error.code === 3
          ? "Location took too long. Try again or search for a place."
          : "We couldn’t find your location. Check location services or search for a place.";
      showNotice(message);
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
  });

  function initializeOutfitFeatures() {
    $("#out-start").value = preferences.outStart;
    $("#out-end").value = preferences.outEnd;
    ["out-start", "out-end"].forEach((id) => {
      $(`#${id}`).addEventListener("change", (event) => {
        preferences[id === "out-start" ? "outStart" : "outEnd"] = event.target.value;
        savePreferences();
        if (activeWeather) renderOutfit(activeWeather.weather, activeWeather.daily, activeWeather.zone);
      });
    });

    document.querySelectorAll("[data-comfort]").forEach((button) => {
      button.addEventListener("click", () => {
        const feedback = button.dataset.comfort;
        preferences.comfortAdjustment = feedback === "hot" ? -2 : feedback === "cold" ? 2 : 0;
        if (!savePreferences()) return;
        $("#comfort-status").textContent = feedback === "right"
          ? "Thanks — your suggestions are back to the default feel."
          : `Thanks — future outfit tips will account for you feeling ${feedback === "hot" ? "warmer" : "cooler"}.`;
        if (activeWeather) renderOutfit(activeWeather.weather, activeWeather.daily, activeWeather.zone);
      });
    });
    $("#comfort-status").textContent = preferences.comfortAdjustment
      ? "Your comfort feedback is included in future suggestions on this device."
      : "";
  }

  let packingDestination = null;
  let packingSearchTimer;
  let packingSearchController;

  function initializePackingAssistant() {
    const input = $("#pack-destination");
    const options = $("#pack-suggestions");
    const result = $("#packing-result");
    const today = new Date();
    const todayValue = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    $("#pack-start").min = todayValue;
    $("#pack-end").min = todayValue;
    $("#pack-start").value = todayValue;
    $("#pack-end").value = todayValue;

    input.addEventListener("input", () => {
      packingDestination = null;
      clearTimeout(packingSearchTimer);
      packingSearchTimer = setTimeout(async () => {
        const query = input.value.trim();
        packingSearchController?.abort();
        options.replaceChildren();
        if (query.length < 2) {
          options.hidden = true;
          input.setAttribute("aria-expanded", "false");
          return;
        }
        const controller = new AbortController();
        packingSearchController = controller;
        try {
          const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
          url.search = new URLSearchParams({ name: query, count: "5", language: "en", format: "json" });
          const response = await fetch(url, { signal: controller.signal });
          if (!response.ok) throw new Error(`Destination search returned ${response.status}.`);
          const places = (await response.json()).results || [];
          options.replaceChildren(...places.map((place) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "suggestion";
            button.setAttribute("role", "option");
            const name = document.createElement("strong");
            name.textContent = place.name;
            const details = document.createElement("small");
            details.textContent = [place.admin1, place.country].filter(Boolean).join(", ");
            const label = document.createElement("span");
            label.append(name, details);
            button.append(document.createTextNode("⌖"), label);
            button.addEventListener("click", () => {
              packingDestination = place;
              input.value = place.name;
              options.hidden = true;
              input.setAttribute("aria-expanded", "false");
            });
            return button;
          }));
          options.hidden = places.length === 0;
          input.setAttribute("aria-expanded", String(places.length > 0));
          if (!places.length) result.textContent = "No destinations found. Try a nearby city or a longer name.";
        } catch (error) {
          if (error.name === "AbortError") return;
          console.error("Destination search failed:", error);
          options.hidden = true;
          input.setAttribute("aria-expanded", "false");
          result.textContent = "Destination search needs an internet connection. Try again shortly.";
        }
      }, 260);
    });

    document.addEventListener("click", (event) => {
      if (!event.target.closest(".packing-search")) {
        options.hidden = true;
        input.setAttribute("aria-expanded", "false");
      }
    });

    $("#pack-start").addEventListener("change", () => {
      $("#pack-end").min = $("#pack-start").value || todayValue;
    });
    $("#packing-build").addEventListener("click", buildPackingList);
  }

  async function buildPackingList() {
    const result = $("#packing-result");
    const startDate = $("#pack-start").value;
    const endDate = $("#pack-end").value;
    if (!packingDestination) {
      result.textContent = "Choose a destination from the search suggestions first.";
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      result.textContent = "Choose valid travel dates, with the end date on or after the start date.";
      return;
    }

    const button = $("#packing-build");
    button.disabled = true;
    button.textContent = "Checking the forecast…";
    result.textContent = "";
    try {
      const url = new URL("https://api.open-meteo.com/v1/forecast");
      url.search = new URLSearchParams({
        latitude: String(packingDestination.latitude),
        longitude: String(packingDestination.longitude),
        daily: "weather_code,temperature_2m_max,temperature_2m_min,uv_index_max,precipitation_probability_max",
        forecast_days: "10",
        timezone: "auto"
      });
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`Trip forecast returned ${response.status}.`);
      const forecast = await response.json();
      const dates = forecast.daily?.time || [];
      const firstDate = dates[0];
      const lastDate = dates[dates.length - 1];
      if (!firstDate || !lastDate || startDate < firstDate || endDate > lastDate) {
        result.textContent = firstDate && lastDate
          ? `That trip is outside the available forecast for ${packingDestination.name}. Forecast dates currently run ${firstDate} through ${lastDate}; choose dates within that range for a forecast-based list.`
          : "The provider didn’t return a usable forecast date range, so a packing list can’t be built yet.";
        return;
      }

      const tripIndices = dates.reduce((indices, date, index) => {
        if (date >= startDate && date <= endDate) indices.push(index);
        return indices;
      }, []);
      if (!tripIndices.length) {
        result.textContent = "There’s no forecast for those dates yet, so a packing list can’t be built.";
        return;
      }

      const recommendations = new Map();
      tripIndices.forEach((index) => {
        const code = forecast.daily.weather_code[index];
        const high = forecast.daily.temperature_2m_max[index];
        const low = forecast.daily.temperature_2m_min[index];
        const weather = {
          temperature_2m: (high + low) / 2,
          apparent_temperature: (high + low) / 2 + Number(preferences.comfortAdjustment || 0),
          rain_chance: forecast.daily.precipitation_probability_max?.[index] || 0,
          precipitation: 0,
          wind_speed_10m: 0,
          uv_index: forecast.daily.uv_index_max?.[index] || 0,
          weather_code: code
        };
        outfitFor(weather).items.forEach((item) => recommendations.set(item[1], item));
      });

      const heading = document.createElement("p");
      heading.className = "packing-summary";
      heading.textContent = `${packingDestination.name} · ${startDate} to ${endDate} · ${tripIndices.length} forecast day${tripIndices.length === 1 ? "" : "s"}`;
      const list = document.createElement("ul");
      list.className = "packing-list";
      const wardrobe = readWardrobe();
      const used = new Set();
      recommendations.forEach((item) => {
        const row = document.createElement("li");
        const match = findWardrobeMatch(item, {
          weather_code: 0,
          rain_chance: 0,
          precipitation: 0,
          apparent_temperature: 10
        }, wardrobe, used);
        if (match) {
          used.add(match.id);
          const photo = document.createElement("img");
          photo.src = match.photo;
          photo.alt = "";
          row.append(photo, document.createTextNode(`${match.name} (from your wardrobe)`));
        } else {
          row.textContent = item[1];
        }
        list.append(row);
      });
      result.replaceChildren(heading, list);
    } catch (error) {
      console.error("Could not build the packing list:", error);
      result.textContent = "The destination forecast couldn’t be loaded. Check your connection and try again.";
    } finally {
      button.disabled = false;
      button.textContent = "Build my packing list";
    }
  }

  function restoreLastPlace() {
    const cached = readCache();
    if (cached) {
      renderForecast(cached.forecast, cached.place, false, cached.airQuality || null);
      return cached.place;
    }
    return { name: "London", admin1: "England", country: "United Kingdom", latitude: 51.5072, longitude: -0.1276 };
  }

  function imageToDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string"
          ? resolve(reader.result)
          : reject(new Error("The selected photo could not be read."));
        reader.onerror = () => reject(new Error("The selected photo could not be read."));
        reader.readAsDataURL(file);
      });
  }

  async function compressWardrobePhoto(file) {
      if (!file.type.startsWith("image/")) throw new Error("Choose an image file for your clothing photo.");
      if (file.size > 12 * 1024 * 1024) throw new Error("That photo is too large. Choose an image under 12 MB.");
      if (typeof createImageBitmap !== "function") throw new Error("Photo editing isn’t supported in this browser.");
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 560 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("This browser couldn’t prepare the photo.");
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        let blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.7));
        if (blob && blob.size > maxPhotoBytes) {
          const smaller = document.createElement("canvas");
          smaller.width = Math.max(1, Math.round(canvas.width * 0.75));
          smaller.height = Math.max(1, Math.round(canvas.height * 0.75));
          smaller.getContext("2d")?.drawImage(canvas, 0, 0, smaller.width, smaller.height);
          blob = await new Promise((resolve) => smaller.toBlob(resolve, "image/jpeg", 0.55));
      }
        if (!blob || blob.size > maxPhotoBytes) throw new Error("This photo is still too large after compression. Try a smaller picture.");
        return await imageToDataUrl(blob);
      } finally {
        bitmap.close();
    }
  }

  function initializeWardrobe() {
      const dialog = $("#wardrobe-dialog");
      const fileInput = $("#wardrobe-file");
      const preview = $("#wardrobe-preview");
      const form = $("#wardrobe-form");
      const closeDialog = () => {
        dialog.close();
        form.reset();
        fileInput.value = "";
        preview.removeAttribute("src");
        preview.hidden = true;
        selectedWardrobePhoto = null;
      };

      $("#wardrobe-add").addEventListener("click", () => {
        if (readWardrobe().length >= maxWardrobeItems) {
          showNotice(`Your wardrobe can hold up to ${maxWardrobeItems} photos.`);
          return;
        }
        fileInput.click();
      });
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          selectedWardrobePhoto = await compressWardrobePhoto(file);
          preview.src = selectedWardrobePhoto;
          preview.hidden = false;
          $("#wardrobe-name").value = file.name.replace(/\.[^.]+$/, "").slice(0, 50);
          $("#wardrobe-name").focus();
          dialog.showModal();
        } catch (error) {
          console.error("Could not prepare wardrobe photo:", error);
          showNotice(error.message || "The photo couldn’t be added. Try another image.");
          fileInput.value = "";
        }
      });
      fileInput.addEventListener("cancel", () => { fileInput.value = ""; });
      $("#wardrobe-cancel").addEventListener("click", closeDialog);
      $("#wardrobe-cancel-secondary").addEventListener("click", closeDialog);
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) closeDialog();
      });
      dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        closeDialog();
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!selectedWardrobePhoto) {
          showNotice("Choose a clothing photo before saving.");
          return;
        }
        const items = readWardrobe();
        if (items.length >= maxWardrobeItems) {
          closeDialog();
          showNotice(`Your wardrobe can hold up to ${maxWardrobeItems} photos.`);
          return;
        }
        const item = {
          id: crypto.randomUUID(),
          name: $("#wardrobe-name").value.trim(),
          category: $("#wardrobe-category").value,
          warmth: Number($("#wardrobe-warmth").value),
          waterproof: $("#wardrobe-waterproof").checked,
          photo: selectedWardrobePhoto
        };
        if (!item.name) {
          $("#wardrobe-name").focus();
          return;
        }
        if (writeWardrobe([...items, item])) {
          closeDialog();
          renderWardrobe();
          if (activeWeather) renderOutfit(activeWeather.weather, activeWeather.daily, activeWeather.zone);
        }
      });
      renderWardrobe();
  }

  function startSky() {
    const canvas = $("#sky");
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return;
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let frame = 0;
    const clouds = Array.from({ length: 5 }, (_, index) => ({
      x: (index * 0.27 - 0.08) * innerWidth,
      y: 25 + index * 52,
      size: .7 + (index % 3) * .17,
      speed: .06 + (index % 2) * .04
    }));
    let raindrops = [];

    function resize() {
      const ratio = Math.min(devicePixelRatio || 1, 1.5);
      width = innerWidth;
      height = innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.max(30, Math.min(160, Math.round(width * height / 18000)));
      raindrops = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        size: 9 + Math.random() * 6,
        speed: 2 + Math.random() * 3,
        drift: .15 + Math.random() * .65
      }));
    }

    function drawCloud(x, y, size) {
      context.beginPath();
      context.ellipse(x, y, 44 * size, 15 * size, 0, 0, Math.PI * 2);
      context.ellipse(x - 24 * size, y + 3 * size, 25 * size, 12 * size, 0, 0, Math.PI * 2);
      context.ellipse(x + 24 * size, y + 4 * size, 27 * size, 11 * size, 0, 0, Math.PI * 2);
      context.fill();
    }

    function drawSunshine() {
      const x = width * .86;
      const y = Math.min(150, Math.max(72, height * .18));
      const glow = context.createRadialGradient(x, y, 12, x, y, 190);
      glow.addColorStop(0, "rgba(255, 221, 153, .2)");
      glow.addColorStop(.45, "rgba(255, 214, 137, .09)");
      glow.addColorStop(1, "rgba(255, 214, 137, 0)");
      context.fillStyle = glow;
      context.fillRect(0, 0, width, height);

      context.save();
      context.strokeStyle = "rgba(255, 201, 107, .38)";
      context.lineWidth = 2;
      context.lineCap = "round";
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
        context.beginPath();
        context.moveTo(x + Math.cos(angle) * 43, y + Math.sin(angle) * 43);
        context.lineTo(x + Math.cos(angle) * 63, y + Math.sin(angle) * 63);
        context.stroke();
      }
      const sun = context.createRadialGradient(x - 8, y - 8, 3, x, y, 34);
      sun.addColorStop(0, "rgba(255, 240, 199, .82)");
      sun.addColorStop(1, "rgba(255, 202, 112, .38)");
      context.fillStyle = sun;
      context.beginPath();
      context.arc(x, y, 30, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }

    function drawRaindrop(drop) {
      const halfWidth = drop.size * .36;
      const dropHeight = drop.size * 1.35;
      context.beginPath();
      context.moveTo(drop.x, drop.y);
      context.bezierCurveTo(
        drop.x - halfWidth * .25, drop.y + dropHeight * .27,
        drop.x - halfWidth * 1.15, drop.y + dropHeight * .66,
        drop.x - halfWidth * .65, drop.y + dropHeight * .91
      );
      context.bezierCurveTo(
        drop.x - halfWidth * .3, drop.y + dropHeight * 1.16,
        drop.x + halfWidth * .3, drop.y + dropHeight * 1.16,
        drop.x + halfWidth * .65, drop.y + dropHeight * .91
      );
      context.bezierCurveTo(
        drop.x + halfWidth * 1.15, drop.y + dropHeight * .66,
        drop.x + halfWidth * .25, drop.y + dropHeight * .27,
        drop.x, drop.y
      );
      context.fillStyle = "rgba(210, 233, 247, .62)";
      context.fill();
      context.strokeStyle = "rgba(255, 255, 255, .48)";
      context.lineWidth = .8;
      context.stroke();
      context.beginPath();
      context.moveTo(drop.x - halfWidth * .18, drop.y + dropHeight * .56);
      context.quadraticCurveTo(
        drop.x - halfWidth * .55, drop.y + dropHeight * .78,
        drop.x - halfWidth * .2, drop.y + dropHeight * .9
      );
      context.strokeStyle = "rgba(255, 255, 255, .62)";
      context.stroke();
    }

    function draw() {
      context.clearRect(0, 0, width, height);
      const weather = document.body.dataset.weather;
      const isClearDay = weather === "clear" && document.body.dataset.day === "day";
      const isRainy = weather === "rain" || weather === "storm";

      if (isClearDay) drawSunshine();

      context.fillStyle = "rgba(255,255,255,.24)";
      const visibleClouds = weather === "clear" ? clouds.slice(0, 2) : clouds;
      visibleClouds.forEach((cloud) => {
        drawCloud(cloud.x, cloud.y, cloud.size);
        if (!reduceMotion) cloud.x += cloud.speed;
        if (cloud.x > width + 90) cloud.x = -100;
      });

      if (isRainy) {
        raindrops.forEach((drop) => {
          drawRaindrop(drop);
          if (!reduceMotion) {
            drop.x += drop.drift;
            drop.y += drop.speed;
            if (drop.y > height + drop.size * 1.35) {
              drop.x = Math.random() * width;
              drop.y = -drop.size;
            }
          }
        });
      }

      if (!reduceMotion) frame = requestAnimationFrame(draw);
    }

    if (reduceMotion) {
      document.addEventListener("skywise-weather-change", draw);
    }

    resize();
    draw();
    addEventListener("resize", () => {
      resize();
      if (reduceMotion) draw();
    }, { passive: true });
  }

  initializeOutfitFeatures();
  initializeDayPlanning();
  initializeSavedPlaces();
  initializePackingAssistant();
  initializeWardrobe();
  startSky();
  loadWeather(restoreLastPlace());
})();
