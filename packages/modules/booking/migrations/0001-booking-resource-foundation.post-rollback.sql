SELECT CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END AS ok,
  CASE WHEN COUNT(*) = 0 THEN 'ready' ELSE 'One or more rolled-back Booking tables remain.' END AS message
FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('booking_resources','booking_availability_blocks','booking_command_receipts');
