import { CommonModule } from "@angular/common";
import { APP_INITIALIZER, NgModule } from "@angular/core";
import { SeasonalService } from "./seasonal.service";

/**
 * Throwaway seasonal module. Import once in src/main.module.ts.
 * To tear down: delete src/seasonal/ and remove this module's import.
 */
@NgModule({
  imports: [
    CommonModule,
  ],
  providers: [
    SeasonalService,
    {
      provide: APP_INITIALIZER,
      useFactory: (svc: SeasonalService) => {
        return () => {
          svc.init()
          return Promise.resolve()
        }
      },
      deps: [ SeasonalService ],
      multi: true,
    },
  ],
})
export class SeasonalModule {}
