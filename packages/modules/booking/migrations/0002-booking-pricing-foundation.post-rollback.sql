SELECT CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready' ELSE 'One or more rolled-back Booking pricing tables remain.' END AS message
FROM information_schema.tables
WHERE table_schema = DATABASE() AND table_name IN ('booking_pricing_plans', 'booking_pricing_rules');
