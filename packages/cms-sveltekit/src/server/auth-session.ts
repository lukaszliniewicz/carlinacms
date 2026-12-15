const unavailableMessage =
  'Editor authentication is temporarily unavailable. Please try again shortly or contact the site administrator.';

function requestsHtml(request: Request) {
  return (
    ['GET', 'HEAD'].includes(request.method) &&
    (request.headers.get('accept') ?? '').includes('text/html')
  );
}

export function createEditorSessionUnavailableResponse(request: Request) {
  const headers = {
    'Cache-Control': 'private, no-store',
    'Retry-After': '60'
  };
  if (!requestsHtml(request)) {
    return Response.json(
      {
        error: unavailableMessage,
        code: 'EDITOR_AUTH_UNAVAILABLE'
      },
      { status: 503, headers }
    );
  }
  return new Response(
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <title>Editor authentication unavailable</title>
  </head>
  <body>
    <main>
      <h1>Editor authentication unavailable</h1>
      <p>${unavailableMessage}</p>
    </main>
  </body>
</html>`,
    {
      status: 503,
      headers: {
        ...headers,
        'Content-Type': 'text/html; charset=utf-8'
      }
    }
  );
}
