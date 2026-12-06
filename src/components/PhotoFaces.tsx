import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  Group,
  Menu,
  Paper,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { TbBan, TbCheck, TbDots, TbPhotoStar, TbSparkles, TbUser, TbUserQuestion, TbX } from 'react-icons/tb';
import { workerApiClient } from '../services/api/WorkerApiClient';
import { CLOSED_SECTIONS, splitFaces, type OpenFaceSections } from '../services/faces';
import {
  markReviewQueueStale,
  refreshAfterReview,
  matchAfterNaming,
  noteRemovedName,
  refreshAfterIgnoring,
  refreshAfterNaming,
  refreshAfterRestoring,
} from '../services/matchQueue';
import { errorMessage, SEARCH_KEYS, UNNAMED_PERSON } from '../services/peopleKeys';
import type { PersonSummary, SerializedFace } from '../types/api';
import CoverBadge from './CoverBadge';
import FaceTile from './FaceTile';
import PersonLabelEditor from './PersonLabelEditor';

const STATUS_LABEL: Record<SerializedFace['status'], string> = {
  auto: 'Auto-matched',
  confirmed: 'Confirmed',
  unassigned: 'Unnamed',
};

const STATUS_ICON = {
  confirmed: <TbCheck aria-hidden color="var(--mantine-color-green-7)" />,
  auto: <TbSparkles aria-hidden color="var(--mantine-color-orange-7)" />,
  unassigned: <TbUserQuestion aria-hidden color="var(--mantine-color-dimmed)" />,
} as const;

/** The face's status as an icon with a tooltip and a text name, so colour is never the only signal. */
const StatusIcon = ({ label, icon }: { label: string; icon: ReactNode }) => (
  <Tooltip label={label}>
    <span role="img" aria-label={label} style={{ display: 'inline-flex' }}>
      {icon}
    </span>
  </Tooltip>
);

const FaceRow = ({
  face,
  index,
  people,
  canManage,
  onNamed,
  onChanged,
}: {
  face: SerializedFace;
  index: number;
  people: PersonSummary[];
  canManage: boolean;
  onNamed: (personId: string, faceId: string) => void;
  onChanged: () => void;
}) => {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const queryClient = useQueryClient();

  const assign = useMutation({
    mutationFn: async (personId: string) => {
      await workerApiClient.assignFace(face.id, personId);
      onNamed(personId, face.id);
    },
  });
  const create = useMutation({
    mutationFn: async (newName: string) => {
      const person = await workerApiClient.createPerson(newName, [face.id]);
      onNamed(person.id, face.id);
    },
    onSuccess: () => {
      setCreating(false);
      setName('');
    },
  });
  const reject = useMutation({
    mutationFn: (personId: string) => workerApiClient.rejectFace(face.id, personId),
    onSuccess: (_r, personId) => {
      noteRemovedName(queryClient, face.id, personId);
      onChanged();
    },
  });
  const unassign = useMutation({
    mutationFn: async (personId: string) => {
      await workerApiClient.unassignFace(face.id);
      noteRemovedName(queryClient, face.id, personId);
    },
    onSuccess: onChanged,
  });

  const confirm = useMutation({
    mutationFn: (personId: string) => workerApiClient.reviewAutoFaces(personId, { confirm: [face.id], reject: [] }),
    onSuccess: () => refreshAfterReview(queryClient),
  });

  const setCover = useMutation({
    mutationFn: (personId: string) => workerApiClient.setPersonCover(personId, face.id),
    onSuccess: onChanged,
  });

  const ignore = useMutation({
    mutationFn: () => workerApiClient.ignoreFaces([face.id]),
    onSuccess: () => refreshAfterIgnoring(queryClient, [face.id]),
  });
  const restore = useMutation({
    mutationFn: () => workerApiClient.restoreFaces([face.id]),
    onSuccess: () => refreshAfterRestoring(queryClient),
  });

  const naming = (assign.error ?? create.error) != null;
  const error =
    assign.error ??
    create.error ??
    reject.error ??
    unassign.error ??
    confirm.error ??
    setCover.error ??
    ignore.error ??
    restore.error;
  const named = face.personId != null && face.status !== 'unassigned';
  const busy =
    assign.isPending ||
    create.isPending ||
    reject.isPending ||
    unassign.isPending ||
    confirm.isPending ||
    setCover.isPending ||
    ignore.isPending ||
    restore.isPending;
  // Only the album owner sees (and can undo) that a face is ignored.
  const ignored = canManage && face.ignored === true;
  const isCover = named && people.find((p) => p.id === face.personId)?.cover?.id === face.id;

  const statusLabel = ignored ? 'Ignored' : STATUS_LABEL[face.status];
  const statusIcon = ignored ? <TbBan aria-hidden color="var(--mantine-color-dimmed)" /> : STATUS_ICON[face.status];

  return (
    <Paper data-testid="face-row" withBorder radius="xl" p={6} pr="sm">
      <Group gap="sm" wrap="wrap" align="center">
        <Group gap={8} wrap="nowrap" align="center">
          <Badge size="xs" circle variant="default">
            {index + 1}
          </Badge>
          <FaceTile face={face} index={index} size={36} round showName={false} />
          {named && (
            <Text size="sm" fw={500} c={face.personName === null ? 'dimmed' : undefined}>
              {face.personName ?? UNNAMED_PERSON}
            </Text>
          )}
          <StatusIcon label={statusLabel} icon={statusIcon} />
          {canManage && !ignored && named && isCover && <CoverBadge />}
        </Group>

        {!canManage ? (
          named ? (
            // A person on a photo the caller does not own is never the caller's: they may only label it.
            <PersonLabelEditor personId={face.personId as string} name={face.personName} />
          ) : null
        ) : ignored ? (
          <Button size="compact-xs" variant="light" disabled={busy} onClick={() => restore.mutate()}>
            Restore
          </Button>
        ) : named ? (
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={`Actions for ${face.personName ?? UNNAMED_PERSON}`}
                disabled={busy}
              >
                <TbDots size={20} aria-hidden />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {face.status === 'auto' && (
                <Menu.Item
                  leftSection={<TbCheck aria-hidden />}
                  onClick={() => confirm.mutate(face.personId as string)}
                >
                  Confirm
                </Menu.Item>
              )}
              {!isCover && (
                <Menu.Item
                  leftSection={<TbPhotoStar aria-hidden />}
                  onClick={() => setCover.mutate(face.personId as string)}
                >
                  Set as cover
                </Menu.Item>
              )}
              {/* Soft: an auto face is already corrected with "Not X"; Remove name is for confirmed faces. */}
              {face.status === 'confirmed' && (
                <Menu.Item leftSection={<TbX aria-hidden />} onClick={() => unassign.mutate(face.personId as string)}>
                  Remove name
                </Menu.Item>
              )}
              <Menu.Item
                color="red"
                leftSection={<TbBan aria-hidden />}
                onClick={() => reject.mutate(face.personId as string)}
              >
                Not {face.personName}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        ) : creating ? (
          <Group gap="xs" align="flex-end">
            <TextInput
              aria-label="Person name"
              placeholder="Name"
              size="xs"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
            />
            <Button
              size="xs"
              loading={create.isPending}
              disabled={name.trim() === ''}
              onClick={() => create.mutate(name.trim())}
            >
              Save name
            </Button>
            <Button size="xs" variant="subtle" onClick={() => setCreating(false)}>
              Cancel
            </Button>
          </Group>
        ) : (
          <Group gap="xs" align="center" wrap="nowrap">
            <Select
              aria-label="Existing person"
              placeholder="Choose a person"
              size="xs"
              searchable
              data={people.map((p) => ({ value: p.id, label: p.name ?? UNNAMED_PERSON }))}
              value={null}
              disabled={busy}
              onChange={(value) => value && assign.mutate(value)}
            />
            <Button size="compact-xs" variant="light" onClick={() => setCreating(true)}>
              New person
            </Button>
            <Tooltip label="Ignore this face">
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label="Ignore"
                disabled={busy}
                onClick={() => ignore.mutate()}
              >
                <TbBan size={20} aria-hidden />
              </ActionIcon>
            </Tooltip>
          </Group>
        )}
      </Group>

      {error && (
        <Text size="xs" c="red" mt={4}>
          {errorMessage(error, naming)}
        </Text>
      )}
    </Paper>
  );
};

const SectionLink = ({
  label,
  count,
  open,
  onClick,
}: {
  label: string;
  count: number;
  open: boolean;
  onClick: () => void;
}) =>
  count === 0 ? null : (
    <Anchor
      component="button"
      type="button"
      size="xs"
      c="dimmed"
      w="fit-content"
      aria-expanded={open}
      onClick={onClick}
    >
      {label} ({count})
    </Anchor>
  );

/** People found in a photo, with controls to name them and correct automatic matches. */
const PhotoFaces = ({
  photoId,
  canEdit,
  open,
  onOpenChange,
}: {
  photoId: string;
  canEdit: boolean;
  /** Controlled by the page so the boxes on the photo follow; kept here when the page passes nothing. */
  open?: OpenFaceSections;
  onOpenChange?: (open: OpenFaceSections) => void;
}) => {
  const queryClient = useQueryClient();
  const [ownOpen, setOwnOpen] = useState(CLOSED_SECTIONS);
  const sections = open ?? ownOpen;
  const setSections = onOpenChange ?? setOwnOpen;
  const { data: faces = [] } = useQuery({
    queryKey: ['photo-faces', photoId],
    queryFn: () => workerApiClient.getPhotoFaces(photoId),
  });
  // The people list only feeds the naming controls, which only the album owner sees.
  const { data: people = [] } = useQuery({
    queryKey: ['people'],
    queryFn: () => workerApiClient.getPeople(),
    enabled: canEdit,
  });

  const refresh = () => {
    markReviewQueueStale(queryClient);
    void queryClient.invalidateQueries({ queryKey: ['photo-faces', photoId] });
    void queryClient.invalidateQueries({ queryKey: ['person-faces'] });
    void queryClient.invalidateQueries({ queryKey: ['people'] });
    for (const key of SEARCH_KEYS) void queryClient.invalidateQueries({ queryKey: [key] });
  };

  // After naming a face, look for the person's other unnamed faces in the background.
  const onNamed = (personId: string, faceId: string) => {
    refreshAfterNaming(queryClient, [faceId]);
    matchAfterNaming(queryClient, personId, [faceId]);
  };

  if (faces.length === 0) return null;
  const { other, ignored, shown } = splitFaces(faces, canEdit, sections);

  return (
    <Stack gap="xs" data-testid="photo-faces">
      <Group gap={6} wrap="nowrap">
        <TbUser aria-hidden color="var(--mantine-color-dimmed)" />
        <Text component="h2" size="xs" fw={600} tt="uppercase" c="dimmed" style={{ letterSpacing: '0.06em' }}>
          People
        </Text>
      </Group>
      <Group gap="xs">
        {shown.map((f, i) => (
          <FaceRow
            key={f.id}
            face={f}
            index={i}
            people={people.filter((p) => p.canEdit)}
            canManage={canEdit}
            onNamed={onNamed}
            onChanged={refresh}
          />
        ))}
      </Group>
      <Group gap="md">
        <SectionLink
          label="Other faces"
          count={other.length}
          open={sections.other}
          onClick={() => setSections({ ...sections, other: !sections.other })}
        />
        <SectionLink
          label="Ignored faces"
          count={ignored.length}
          open={sections.ignored}
          onClick={() => setSections({ ...sections, ignored: !sections.ignored })}
        />
      </Group>
    </Stack>
  );
};

export default PhotoFaces;
