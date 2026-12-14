-- Restarts the simulated market after the simulation's volatility was
-- retuned: clears rehearsal trading and history so the next tick reseeds the
-- candles at the new volatility. Only simulated data lives in these tables.

DELETE FROM market_fills;
DELETE FROM market_orders;
DELETE FROM market_candles;
DELETE FROM market_news;
UPDATE market_instruments
SET last_price_cents = prev_close_cents,
    fair_value_cents = prev_close_cents,
    day_high_cents = prev_close_cents,
    day_low_cents = prev_close_cents,
    volume = 0,
    last_tick_direction = 0;
UPDATE market_clock SET tick_count = 0, last_tick_at = now();
