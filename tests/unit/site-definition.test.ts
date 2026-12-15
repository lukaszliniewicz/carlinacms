import { describe, expect, it } from 'vitest';
import {
  agentResourceName,
  agentResourceUri,
  agentToolName,
  siteNavigationAreas
} from '@carlinacms/core/site-definition';
import { northstarSiteDefinition } from '$lib/site/definition';

describe('site definition', () => {
  it('keeps identity and external namespaces installation-owned', () => {
    expect(northstarSiteDefinition).toMatchObject({
      id: 'northstar',
      name: 'Northstar',
      organization: {
        name: 'Northstar Labs',
        countryCode: 'PL',
        contactType: 'product support',
        logo: {
          path: '/mark.svg',
          width: 128,
          height: 128
        }
      },
      agent: {
        serverName: 'Northstar CMS',
        apiName: 'Northstar Content API',
        toolPrefix: 'northstar',
        resourceScheme: 'northstar',
        appPasswordHeader: 'X-Northstar-App-Password'
      },
      auth: {
        cookiePrefix: 'northstar',
        editModeCookie: 'northstar_edit_mode'
      },
      navigation: {
        areas: [
          { id: 'primary', label: 'Main menu' },
          { id: 'footer', label: 'Footer menu' }
        ]
      },
      mail: {
        defaultFrom: 'editor@northstar.local'
      }
    });
  });

  it('builds agent names without embedding a deployment name in the helpers', () => {
    const agent = {
      serverName: 'Example CMS',
      apiName: 'Example Content API',
      toolPrefix: 'example',
      resourceScheme: 'example',
      appPasswordHeader: 'X-Example-App-Password'
    };
    expect(agentToolName(agent, 'list_pages')).toBe('example_list_pages');
    expect(agentResourceName(agent, 'block-catalog')).toBe(
      'example-block-catalog'
    );
    expect(agentResourceUri(agent, '/pages/{id}')).toBe('example://pages/{id}');
  });

  it('lets an implementation declare the menu locations it renders', () => {
    expect(siteNavigationAreas(northstarSiteDefinition)).toMatchObject([
      { id: 'primary', label: 'Main menu' },
      { id: 'footer', label: 'Footer menu' }
    ]);

    expect(() =>
      siteNavigationAreas({
        ...northstarSiteDefinition,
        navigation: {
          areas: [
            { id: 'primary', label: 'First' },
            { id: 'primary', label: 'Duplicate' }
          ]
        }
      })
    ).toThrow('declared more than once');
  });
});
