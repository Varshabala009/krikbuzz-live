import { Volume2, VolumeX } from 'lucide-react';

/** "Commentary voice" on/off, near the score. Off until the fan turns it on. */
export function VoiceToggle({ enabled, unavailable, onToggle }: { enabled: boolean; unavailable: string | null; onToggle: () => void }) {
  const label = unavailable ? `Commentary voice unavailable: ${unavailable}` : enabled ? 'Commentary voice on. Turn off' : 'Commentary voice off. Turn on';
  return (
    <button
      type="button" onClick={onToggle} disabled={unavailable !== null} aria-pressed={enabled} aria-label={label} title={unavailable ?? (enabled ? 'Turn the commentary voice off' : 'Turn the commentary voice on')}
      // the tap area stays 44 px; what shows is a pill the height of the Live badge
      className="group inline-flex min-h-11 min-w-11 items-center justify-center disabled:cursor-not-allowed"
    >
      <span className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs font-medium transition-colors group-disabled:text-muted ${enabled ? 'bg-accent/12 text-accent' : 'bg-raised text-muted group-hover:text-primary'}`}>
        {enabled ? <Volume2 className="h-4 w-4" aria-hidden /> : <VolumeX className="h-4 w-4" aria-hidden />}
        <span className="hidden sm:inline">Commentary voice</span>
      </span>
      {unavailable && <span className="sr-only">{unavailable}</span>}
    </button>
  );
}
