// See https://svelte.dev/docs/kit/types#app.d.ts for information about these interfaces
declare global {
    namespace App {
        interface Locals {
            region: 'IOI' | 'WW';
        }
    }

    interface Window {
        Cookiebot?: {
            consent?: {
                statistics?: boolean;
            };
        };

        gtag?: (...args: any[]) => void;
    }
}

export {};