import { APP_INITIALIZER } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { Capacitor } from '@capacitor/core';
import { inject as injectAnalytics } from '@vercel/analytics';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { RouteReuseStrategy, Router, provideRouter } from '@angular/router';
import { IonicRouteStrategy, provideIonicAngular } from '@ionic/angular/standalone';
import { defineCustomElements } from '@ionic/pwa-elements/loader';
import { AppComponent } from './app/app.component';
import { routes } from './app/app.routes';
import { authInterceptor } from './app/core/auth/auth.interceptor';
import { installWizardDraft } from './app/core/wizard-draft';
import { WizardStore } from './app/core/wizard.store';

bootstrapApplication(AppComponent, {
  providers: [
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideIonicAngular({ mode: 'md' }),
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor])),
    {
      provide: APP_INITIALIZER,
      multi: true,
      deps: [WizardStore, Router],
      useFactory: (store: WizardStore, router: Router) => {
        // Factory runs in an injection context, which effect() needs. Do it before the first navigation.
        installWizardDraft(store, router);
        return () => undefined;
      }
    }
  ]
}).then(() => {
  // Camera web UI and analytics are not needed for the first paint.
  defineCustomElements(window);
  if (!Capacitor.isNativePlatform()) injectAnalytics();
}).catch(err => console.error(err));
