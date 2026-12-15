import type { SiteLocale } from '@carlinacms/core/content-types';
import type { InterfaceLanguage } from '@carlinacms/sveltekit/i18n/interface-languages';
import type { Session, User } from 'better-auth';

declare global {
  namespace App {
    interface Locals {
      session: Session | null;
      user:
        | (User & {
            role?: string | null;
            twoFactorEnabled?: boolean | null;
          })
        | null;
      passwordChangeRequired: boolean;
      siteLocale?: SiteLocale;
      interfaceLanguage?: InterfaceLanguage;
    }
  }
}

export {};
