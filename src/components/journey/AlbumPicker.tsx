import { Combobox, Pill, PillsInput, Text, useCombobox } from '@mantine/core';
import { useEffect, useEffectEvent, useState } from 'react';
import type { JourneyAlbumPhotos } from '../../journey/types';

/** Options shown at one time. Typing finds the others. */
const SHOWN = 20;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Jun 2012 · 48 GPS" for a loaded album, or null. */
function albumInfo(album: JourneyAlbumPhotos | undefined): string | null {
  if (!album) return null;
  const m = album.date ? /^(\d{4})-(\d{2})/.exec(album.date) : null;
  const gps = album.gps.length ? `${album.gps.length} GPS` : 'no GPS';
  return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]} · ${gps}` : gps;
}

interface Props {
  /** The albums of the journey, in date order. */
  albums: string[];
  /** All album names that the viewer can see. */
  names: string[];
  loaded: Map<string, JourneyAlbumPhotos>;
  max: number;
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
}

/** The albums of a journey as chips, and a typeahead that adds one. At the limit, the typeahead hides. */
export function AlbumPicker({ albums, names, loaded, max, onAdd, onRemove }: Props) {
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  const [find, setFind] = useState('');
  const full = albums.length >= max;
  const q = find.trim().toLowerCase();
  const options = names.filter((n) => !albums.includes(n) && n.toLowerCase().includes(q));
  const first = options[0];
  // Select the first match after the options render, so that Enter adds it.
  // The combobox store is a new object on each render: read it in an effect event, so a re-render keeps the arrow keys' choice.
  const selectFirst = useEffectEvent(() => combobox.selectFirstOption());
  useEffect(() => {
    if (q) selectFirst();
  }, [q, first]);

  return (
    <Combobox
      store={combobox}
      onOptionSubmit={(name) => {
        onAdd(name);
        setFind('');
        combobox.closeDropdown();
      }}
    >
      <Combobox.DropdownTarget>
        <PillsInput aria-label="Albums">
          <Pill.Group>
            {albums.map((a) => (
              <Pill key={a} withRemoveButton onRemove={() => onRemove(a)} removeButtonProps={{ 'aria-label': `Remove ${a}`, 'aria-hidden': false, tabIndex: 0 }}>
                {a}
                {albumInfo(loaded.get(a)) && (
                  <Text span size="xs" c="dimmed" ml={6}>
                    {albumInfo(loaded.get(a))}
                  </Text>
                )}
              </Pill>
            ))}
            {!full && (
              <Combobox.EventsTarget>
                <PillsInput.Field
                  placeholder="Add an album…"
                  value={find}
                  onFocus={() => combobox.openDropdown()}
                  onBlur={() => combobox.closeDropdown()}
                  onChange={(e) => {
                    setFind(e.currentTarget.value);
                    combobox.openDropdown();
                  }}
                />
              </Combobox.EventsTarget>
            )}
          </Pill.Group>
        </PillsInput>
      </Combobox.DropdownTarget>
      {full && (
        <Text size="xs" c="dimmed" mt={4}>
          {max} albums at most
        </Text>
      )}
      <Combobox.Dropdown hidden={full}>
        <Combobox.Options mah={280} style={{ overflowY: 'auto' }}>
          {options.slice(0, SHOWN).map((n) => (
            <Combobox.Option key={n} value={n}>
              <Text size="sm">{n}</Text>
              {albumInfo(loaded.get(n)) && (
                <Text size="xs" c="dimmed">
                  {albumInfo(loaded.get(n))}
                </Text>
              )}
            </Combobox.Option>
          ))}
          {!options.length && <Combobox.Empty>No album found</Combobox.Empty>}
          {options.length > SHOWN && (
            <Combobox.Empty>
              {options.length - SHOWN} more. Type to find one.
            </Combobox.Empty>
          )}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
