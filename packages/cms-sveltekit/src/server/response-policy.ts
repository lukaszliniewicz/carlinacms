/** Apply site defaults without weakening a route's stricter privacy headers. */
export function applyResponsePrivacyPolicy(
  response: Response,
  stagingNoindex: boolean
): void {
  if (response.headers.get('Referrer-Policy') !== 'no-referrer') {
    response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  }
  if (stagingNoindex) {
    const directives = new Set(
      (response.headers.get('X-Robots-Tag') ?? '')
        .split(',')
        .map((value) => value.trim().toLowerCase())
        .filter((value) => value && value !== 'index' && value !== 'follow')
    );
    directives.add('noindex');
    directives.add('nofollow');
    response.headers.set('X-Robots-Tag', [...directives].join(', '));
  }
}
