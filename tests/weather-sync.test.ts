import { describe, expect, it } from 'vitest';
import {
  WX_CACHE_TTL_MS,
  syncWeatherFromCurrent,
  weather,
  wxCoordKey,
  wxd,
} from '../src/js/features/weather/index.js';

describe('weather sync between top pill and expanded deck', () => {
  it('uses unified coordinate precision and 10m cache TTL', () => {
    expect(WX_CACHE_TTL_MS).toBe(10 * 60 * 1000);
    expect(wxCoordKey({ lat: 23.81034, lon: 90.41252 })).toBe('23.810,90.413');
  });

  it('syncs pill weather summary and deck temp together without drift', () => {
    const loc = { lat: 23.81034, lon: 90.41252, city: 'Dhaka', cc: 'BD' };
    wxd.data = {
      unit: 'C',
      locKey: wxCoordKey(loc),
      place: 'Dhaka',
      temp: 26,
      feels: 27,
      hum: 70,
      code: 1,
      isDay: true,
      precip: 0,
      rain: 0,
      pres: 1012,
      wind: 8,
      wdir: 120,
      vis: 10000,
      uv: 4,
      hi: 29,
      lo: 18,
      days: [],
      ti: 0,
      rises: [],
      sets: [],
      riseT: [],
      setT: [],
      aqi: 60,
    };

    syncWeatherFromCurrent({
      temp: 27.2,
      code: 2,
      isDay: true,
      precip: 0,
      rain: 0,
      unit: 'C',
      loc,
      syncDeckData: true,
    });

    expect(weather.text).toBe('27°C');
    expect(weather.condition).toBe('Partly Cloudy');
    expect(weather.key).toBe('23.810,90.413|C');
    expect(wxd.data.temp).toBe(27.2);
  });
});
