ALTER TABLE pages
  ADD COLUMN structured_content JSON NULL AFTER body_html;
