import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { Theme } from '../../models/metronome.models';

@Component({
  selector: 'app-metronome-header',
  templateUrl: './metronome-header.html',
  styleUrl: './metronome-header.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MetronomeHeaderComponent {
  readonly title = input.required<string>();
  readonly theme = input.required<Theme>();
  readonly isMenuOpen = input.required<boolean>();

  readonly toggleMenu = output<void>();
  readonly toggleTheme = output<void>();
}
