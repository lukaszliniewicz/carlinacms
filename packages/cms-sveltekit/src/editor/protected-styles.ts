/**
 * Gives the editor's rules the weight of an ID inside a site's page, so a rule
 * the site writes for its own `.hero button` cannot restyle a control that
 * stands in the hero. Their order among themselves stays the same.
 */
export const protectEditorStyles = (css: string) =>
  `:is(html,#carlinacms-editor){${css}}`;
