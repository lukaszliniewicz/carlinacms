ALTER TABLE team_members
  ADD INDEX team_locale_order_idx (
    locale,
    sort_order
  );
