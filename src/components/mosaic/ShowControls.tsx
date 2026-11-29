import { ActionIcon, Popover, Stack, Text, UnstyledButton } from '@mantine/core';
import { useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { MdMusicNote, MdMusicOff, MdTimer } from 'react-icons/md';
import { TRACKS, type TrackId } from '../../mosaic/music/tracks';
import type { ShowSettings } from '../../mosaic/settings';
import { HOLD_MAX_MS, HOLD_MIN_MS, HOLD_MS } from '../../mosaic/timeline';

/** An icon button of the player bar that opens a small panel. */
export function Panel(props: { label: string; icon: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  // Escape closes the panel only: without this, the page dialog closes too.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    setOpen(false);
  };
  return (
    <Popover opened={open} onChange={setOpen} position="top-end" withinPortal={false} trapFocus>
      <Popover.Target>
        <ActionIcon
          size="xl"
          radius="xl"
          variant="subtle"
          color="gray.0"
          aria-label={props.label}
          title={props.label}
          onClick={() => setOpen((v) => !v)}
        >
          {props.icon}
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown className="pdx-mosaic-list" onKeyDown={onKeyDown}>
        {props.children(() => setOpen(false))}
      </Popover.Dropdown>
    </Popover>
  );
}

/** The picked music track, or "Off". */
export function MusicPanel(props: { track: TrackId | null; onChange: (track: TrackId | null) => void }): ReactElement {
  const name = TRACKS.find((t) => t.id === props.track)?.name ?? 'Off';
  const choices: { id: TrackId | null; name: string }[] = [{ id: null, name: 'Off' }, ...TRACKS];
  return (
    <Panel label={`Music: ${name}`} icon={props.track ? <MdMusicNote size={22} /> : <MdMusicOff size={22} />}>
      {(close) => (
        <Stack gap={4}>
          {choices.map((choice) => (
            <UnstyledButton
              key={choice.name}
              className="pdx-mosaic-row"
              aria-pressed={props.track === choice.id}
              onClick={() => {
                props.onChange(choice.id);
                close();
              }}
            >
              <Text size="sm">{choice.name}</Text>
            </UnstyledButton>
          ))}
        </Stack>
      )}
    </Panel>
  );
}

/** The music track and the time for each person. */
export default function ShowControls(props: {
  settings: ShowSettings;
  /** The selected people, in the order of the show. */
  people: { id: string; name: string }[];
  onChange: (next: ShowSettings) => void;
}): ReactElement {
  const { settings } = props;
  return (
    <>
      <MusicPanel track={settings.track} onChange={(track) => props.onChange({ ...settings, track })} />
      <Panel label="Time for each person" icon={<MdTimer size={22} />}>
        {() => (
          <Stack gap="sm">
            {props.people.map((person) => {
              const seconds = (settings.holds[person.id] ?? HOLD_MS) / 1000;
              return (
                <label key={person.id} className="pdx-mosaic-hold">
                  <Text size="sm" span truncate>
                    {person.name}
                  </Text>
                  <Text size="sm" span className="pdx-mosaic-time">
                    {seconds} s
                  </Text>
                  <input
                    type="range"
                    aria-label={`Seconds for ${person.name}`}
                    min={HOLD_MIN_MS / 1000}
                    max={HOLD_MAX_MS / 1000}
                    step={1}
                    value={seconds}
                    onChange={(event) =>
                      props.onChange({
                        ...settings,
                        holds: { ...settings.holds, [person.id]: Number(event.currentTarget.value) * 1000 },
                      })
                    }
                  />
                </label>
              );
            })}
          </Stack>
        )}
      </Panel>
    </>
  );
}
