import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FooterComponent } from './footer/footer';
import { MetronomePageComponent } from './components/metronome-page/metronome-page';

@Component({
  selector: 'app-root',
  imports: [MetronomePageComponent, FooterComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
