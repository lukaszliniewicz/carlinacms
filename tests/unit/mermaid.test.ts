import { describe, expect, it } from 'vitest';
import {
  extractMermaidDiagramInputs,
  validateMermaidInput
} from '@carlinacms/sveltekit/diagrams/mermaid';
import { validateMermaidSource } from '@carlinacms/sveltekit/server/content/mermaid-validation';

describe('Mermaid diagram contract', () => {
  it('extracts source and localized metadata from the persisted HTML contract', () => {
    expect(
      extractMermaidDiagramInputs(
        '<figure class="content-diagram" data-content-block="mermaid" data-block-id="diagram-1" data-diagram-title="A &amp; B" data-diagram-description="A request reaches B"><pre class="content-diagram-source"><code>flowchart LR\n  A --&gt; B</code></pre><figcaption>Request flow</figcaption></figure>'
      )
    ).toEqual([
      {
        source: 'flowchart LR\n  A --> B',
        title: 'A & B',
        description: 'A request reaches B',
        caption: 'Request flow',
        blockId: 'diagram-1'
      }
    ]);
  });

  it('rejects missing accessibility text and author-controlled configuration', () => {
    expect(
      validateMermaidInput({
        source: 'flowchart LR\nA --> B',
        title: '',
        description: ''
      })
    ).toMatchObject({ ok: false, message: expect.stringMatching(/title/i) });
    expect(
      validateMermaidInput({
        source: '%%{init: {"theme": "dark"}}%%\nflowchart LR\nA --> B',
        title: 'Flow',
        description: 'A reaches B'
      })
    ).toMatchObject({
      ok: false,
      message: expect.stringMatching(/configuration/i)
    });
  });

  it('parses valid definitions and reports invalid syntax without rendering SVG', async () => {
    await expect(
      validateMermaidSource({
        source: 'flowchart LR\n  A[Start] --> B[Finish]',
        title: 'Workflow',
        description: 'Start leads to finish.'
      })
    ).resolves.toMatchObject({ ok: true, diagramType: 'flowchart-v2' });
    await expect(
      validateMermaidSource({
        source: 'flowchart LR\n  A -->',
        title: 'Broken workflow',
        description: 'An incomplete connection.'
      })
    ).resolves.toMatchObject({ ok: false });
  });
});
