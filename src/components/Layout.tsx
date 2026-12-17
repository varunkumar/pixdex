import {
  ActionIcon,
  AppShell,
  Box,
  Burger,
  Button,
  Container,
  Group,
  Menu,
  NavLink,
  Text,
  useComputedColorScheme,
  useMantineColorScheme,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { Fragment, useEffect, useRef } from 'react';
import type { IconType } from 'react-icons';
import { MdAdminPanelSettings, MdAlbum, MdArrowDropDown, MdArrowDropUp, MdDarkMode, MdHome, MdLightMode, MdLogout, MdMap, MdPets, MdPeople, MdPhoto, MdPlace, MdSearch, MdTimeline } from 'react-icons/md';
import { Link, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { useMe } from '../hooks/useMe';
import { BRAND, HEADER_GRADIENT } from '../theme';
import { AlbumJump, AlbumJumpButton } from './AlbumJump';
import MatchStatus from './MatchStatus';
import { UserAvatar } from './UserAvatar';

interface NavItem {
  to: string;
  label: string;
  icon: IconType;
  end: boolean;
}

const LINKS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: MdHome, end: true },
  { to: '/albums', label: 'Albums', icon: MdAlbum, end: false },
  { to: '/timeline', label: 'Timeline', icon: MdTimeline, end: false },
  { to: '/map', label: 'Map', icon: MdPlace, end: false },
  { to: '/search', label: 'Search', icon: MdSearch, end: false },
  { to: '/people', label: 'People', icon: MdPeople, end: false },
  { to: '/daily', label: 'Daily pick', icon: MdPhoto, end: false },
  { to: '/wildlife', label: 'Wildlife', icon: MdPets, end: false },
  { to: '/journeys', label: 'Journeys', icon: MdMap, end: false },
];

/** Shown (never disabled) only to the admin. */
const ADMIN_LINK: NavItem = { to: '/admin/access', label: 'Access', icon: MdAdminPanelSettings, end: false };

const HeaderLink = ({ to, label, icon: Icon, end }: NavItem) => {
  const active = useMatch({ path: to, end }) !== null;
  return (
    <Button
      component={Link}
      to={to}
      variant="subtle"
      color="white"
      size="compact-md"
      leftSection={<Icon />}
      aria-current={active ? 'page' : undefined}
      style={{ background: active ? 'rgba(255,255,255,0.22)' : undefined }}
    >
      {label}
    </Button>
  );
};

const DrawerLink = ({ to, label, icon: Icon, end, onNavigate }: NavItem & { onNavigate: () => void }) => {
  const active = useMatch({ path: to, end }) !== null;
  return (
    <NavLink
      component={Link}
      to={to}
      label={label}
      leftSection={<Icon />}
      active={active}
      onClick={onNavigate}
    />
  );
};

const focusSearchBox = () => document.querySelector<HTMLElement>('[data-search-box]')?.focus();

/** Cmd+K on a Mac, Ctrl+K elsewhere: open Search with its box in focus. Ctrl+K on a Mac stays a text editing key. */
function useSearchShortcut() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const wanted = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mac = /Mac|iPhone|iPad/.test(navigator.platform);
      const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (!mod || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (pathname === '/search') focusSearchBox();
      else {
        wanted.current = true;
        void navigate('/search');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pathname, navigate]);

  // The Search page is in the DOM by the time this effect runs.
  useEffect(() => {
    if (!wanted.current || pathname !== '/search') return;
    wanted.current = false;
    focusSearchBox();
  }, [pathname]);
}

const Layout = () => {
  useSearchShortcut();
  const [opened, { toggle, close }] = useDisclosure(false);
  const [albumBox, albumBoxActions] = useDisclosure(false);
  const { setColorScheme } = useMantineColorScheme();
  const scheme = useComputedColorScheme('light');
  const { email, admin } = useMe();
  const links = admin ? [...LINKS, ADMIN_LINK] : LINKS;

  return (
    <AppShell
      header={{ height: 60 }}
      navbar={{ width: 260, breakpoint: 'xl', collapsed: { desktop: true, mobile: !opened } }}
      padding="md"
    >
      <a
        href="#main"
        className="pdx-skip"
        onClick={(e) => {
          // Focus only: a hash in the address would be a navigation to the router.
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to main content
      </a>
      <AppShell.Header style={{ background: HEADER_GRADIENT, border: 'none' }}>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="md" wrap="nowrap">
            <Burger
              opened={opened}
              onClick={() => {
                // Only the burger opens the drawer, so the album box starts closed each time.
                albumBoxActions.close();
                toggle();
              }}
              hiddenFrom="xl"
              size="sm"
              color="white"
              aria-label="Toggle navigation"
            />
            <Link
              to="/"
              style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none' }}
            >
              <img src="/pixdex-icon.svg" alt="" width={32} height={32} />
              <Text
                fw={700}
                fz="xl"
                c="white"
                style={{ fontFamily: 'var(--mantine-font-family-headings)' }}
              >
                {BRAND}
              </Text>
            </Link>
            <Group gap={4} visibleFrom="xl" wrap="nowrap">
              {links.map((item) =>
                item.to === '/albums' ? (
                  <Group key={item.to} gap={0} wrap="nowrap">
                    <HeaderLink {...item} />
                    <AlbumJumpButton />
                  </Group>
                ) : (
                  <HeaderLink key={item.to} {...item} />
                )
              )}
            </Group>
          </Group>

          <Group gap="xs" wrap="nowrap">
            <ActionIcon
              variant="subtle"
              color="white"
              onClick={() => setColorScheme(scheme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle colour scheme"
            >
              {scheme === 'dark' ? <MdLightMode /> : <MdDarkMode />}
            </ActionIcon>
            {email && (
              <Menu position="bottom-end" width={240}>
                <Menu.Target>
                  <ActionIcon variant="transparent" radius="xl" size={44} aria-label={`Account menu for ${email}`}>
                    <UserAvatar email={email} tooltip={false} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Label>Signed in as</Menu.Label>
                  <Text size="sm" px="sm" pb="xs" style={{ wordBreak: 'break-all' }}>
                    {email}
                  </Text>
                  <Menu.Item component="a" href="/cdn-cgi/access/logout" leftSection={<MdLogout />}>
                    Log out
                  </Menu.Item>
                  <Menu.Divider />
                  <Menu.Label data-testid="app-version">PixdeX {__APP_VERSION__}</Menu.Label>
                </Menu.Dropdown>
              </Menu>
            )}
            {!email && (
              <Button
                component="a"
                href="/cdn-cgi/access/logout"
                variant="subtle"
                color="white"
                size="compact-md"
                leftSection={<MdLogout />}
                visibleFrom="xl"
              >
                Log out
              </Button>
            )}
          </Group>
        </Group>
      </AppShell.Header>

      {/* Closed, the drawer is only moved off screen: `inert` keeps its links out of the tab order too. */}
      <AppShell.Navbar p="md" inert={!opened} style={{ overflowY: 'auto' }}>
        {links.map((item) =>
          item.to === '/albums' ? (
            <Fragment key={item.to}>
              <Group gap={0} wrap="nowrap">
                <Box flex={1}>
                  <DrawerLink {...item} onNavigate={close} />
                </Box>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size={44}
                  aria-label="Go to album"
                  aria-expanded={albumBox}
                  onClick={albumBoxActions.toggle}
                >
                  {albumBox ? <MdArrowDropUp size={24} /> : <MdArrowDropDown size={24} />}
                </ActionIcon>
              </Group>
              {opened && albumBox && (
                <Box px="sm" pb="xs">
                  <AlbumJump onClose={close} />
                </Box>
              )}
            </Fragment>
          ) : (
            <DrawerLink key={item.to} {...item} onNavigate={close} />
          )
        )}
        {email && (
          <Group gap="sm" px="sm" py="xs" wrap="nowrap">
            <UserAvatar email={email} tooltip={false} />
            <Text size="sm" style={{ wordBreak: 'break-all' }}>
              {email}
            </Text>
          </Group>
        )}
        <NavLink component="a" href="/cdn-cgi/access/logout" label="Log out" leftSection={<MdLogout />} />
      </AppShell.Navbar>

      <AppShell.Main id="main" tabIndex={-1}>
        <Container size="xl" py="md">
          <Outlet />
        </Container>
        <MatchStatus />
      </AppShell.Main>
    </AppShell>
  );
};

export default Layout;
