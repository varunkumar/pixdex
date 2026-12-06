import { Box, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import {
  TbAperture,
  TbCamera,
  TbChevronRight,
  TbCircleDot,
  TbFile,
  TbLayoutGrid,
  TbRuler2,
  TbTrees,
  TbSparkles,
  TbLicense,
} from 'react-icons/tb';
import { exposureSummary } from '../services/exif';
import type { SerializedPhoto } from '../types/api';

function formatBytes(bytes: number | null | undefined): string | null {
  if (bytes == null) return null;
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

interface InfoRow {
  key: string;
  icon: ReactNode;
  value: string;
}

const Row = ({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) => (
  <Box style={{ display: 'grid', gridTemplateColumns: '22px 1fr', gap: 10 }}>
    <Box c="dimmed" style={{ marginTop: 2 }}>
      {icon}
    </Box>
    <Box>
      <Text size="sm">{children}</Text>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
    </Box>
  </Box>
);

/** The facts people rarely need, folded away: camera, lens, exposure, size, format, AI score and watermark. */
const PhotoInfo = ({ photo }: { photo: SerializedPhoto }) => {
  const exposure = exposureSummary(photo);
  const dimensions = photo.width && photo.height ? `${photo.width} × ${photo.height}` : null;
  const size = formatBytes(photo.fileSize);
  const fileLine = [photo.format?.toUpperCase(), size].filter(Boolean).join(' · ');
  const candidates: (InfoRow | false | null | undefined | '')[] = [
    photo.cameraModel && { key: 'Camera', icon: <TbCamera size={20} aria-hidden />, value: photo.cameraModel },
    photo.lensModel && { key: 'Lens', icon: <TbCircleDot size={20} aria-hidden />, value: photo.lensModel },
    photo.environment && { key: 'Scene', icon: <TbTrees size={20} aria-hidden />, value: photo.environment },
    photo.patterns.length > 0 && {
      key: 'Patterns',
      icon: <TbLayoutGrid size={20} aria-hidden />,
      value: photo.patterns.map(String).join(', '),
    },
    exposure.length > 0 && { key: 'Exposure', icon: <TbAperture size={20} aria-hidden />, value: exposure.join(' · ') },
    dimensions && { key: 'Dimensions', icon: <TbRuler2 size={20} aria-hidden />, value: dimensions },
    fileLine && { key: 'Format and size', icon: <TbFile size={20} aria-hidden />, value: fileLine },
    photo.aestheticScore != null && {
      key: 'AI aesthetics',
      icon: <TbSparkles size={20} aria-hidden />,
      value: `${photo.aestheticScore.toFixed(1)} / 10`,
    },
    // Unknown (null) is left out entirely rather than shown as "Unknown".
    photo.hasWatermark != null && {
      key: 'Watermark',
      icon: <TbLicense size={20} aria-hidden />,
      value: photo.hasWatermark ? 'Yes' : 'No',
    },
  ];
  const rows = candidates.filter((r): r is InfoRow => !!r);
  if (rows.length === 0) return null;

  return (
    <details className="pdx-disclosure">
      <summary>
        <TbChevronRight aria-hidden className="pdx-chevron" /> Details
      </summary>
      <Box
        mt="sm"
        style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px 20px' }}
      >
        {rows.map((r) => (
          <Row key={r.key} icon={r.icon} label={r.key}>
            {r.value}
          </Row>
        ))}
      </Box>
    </details>
  );
};

export default PhotoInfo;
