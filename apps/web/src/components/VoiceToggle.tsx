import { Volume2, VolumeX } from 'lucide-react';

/** "Commentary voice" on/off, near the score. Off until the fan turns it on. */
export function VoiceToggle({ enabled, unavailable, onToggle }: { enabled: boolean; unavailable: string | null; onToggle: () => void }) {
  const label = unavailable ? `Commentary voice unavailable: ${unavailable}` : enabled ? 'Commentary voice on. Turn off' : 'Commentary voice off. Turn on';
  return (
    <button
      type="button" onClick={onToggle} disabled={unavailable !== null} aria-pressed={enabled} aria-label={label} title={unavailable ?? (enabled ? 'Turn the commentary voice off' : 'Turn the commentary voice on')}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-md border px-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:text-muted ${enabled ? 'border-accent text-accent' : 'border-line text-muted hover:text-primary'}`}
    >
      {enabled ? <Volume2 className="h-4 w-4" aria-hidden /> : <VolumeX className="h-4 w-4" aria-hidden />}
      <span className="hidden sm:inline">Commentary voice</span>
      <span className="sm:hidden">Voice</span>
      {unavailable && <span className="sr-only">{unavailable}</span>}
    </button>
  );
}
