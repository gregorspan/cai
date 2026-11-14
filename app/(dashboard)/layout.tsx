'use client';

import Link from 'next/link';
import { useEffect, useState, Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { Leaf, Home, LogOut, Menu, Plug, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { signOut } from '@/app/(login)/actions';
import { usePathname, useRouter } from 'next/navigation';
import { User } from '@/lib/db/schema';
import useSWR, { mutate } from 'swr';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

function UserMenu() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { data: user } = useSWR<User>('/api/user', fetcher);
  const router = useRouter();

  async function handleSignOut() {
    await signOut();
    mutate('/api/user');
    router.push('/');
  }

  if (!user) {
    return (
      <>
        <Link
          href="/pricing"
          className="text-sm font-medium text-gray-700 hover:text-gray-900"
        >
          Pricing
        </Link>
        <Button asChild variant="outline" size="sm" className="rounded-full">
          <Link href="/sign-in">Sign in</Link>
        </Button>
      </>
    );
  }

  return (
    <DropdownMenu open={isMenuOpen} onOpenChange={setIsMenuOpen}>
      <DropdownMenuTrigger>
        <Avatar className="cursor-pointer size-9">
          <AvatarImage alt={user.name || ''} />
          <AvatarFallback>
            {(user.name || user.email).charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="flex flex-col gap-1">
        <DropdownMenuItem className="cursor-pointer">
          <Link href="/settings/mcp" className="flex w-full items-center">
            <Plug className="mr-2 h-4 w-4" />
            <span>MCP access</span>
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem className="cursor-pointer">
          <Link href="/dashboard" className="flex w-full items-center">
            <Home className="mr-2 h-4 w-4" />
            <span>Team & billing</span>
          </Link>
        </DropdownMenuItem>
        <form action={handleSignOut} className="w-full">
          <button type="submit" className="flex w-full">
            <DropdownMenuItem className="w-full flex-1 cursor-pointer">
              <LogOut className="mr-2 h-4 w-4" />
              <span>Sign out</span>
            </DropdownMenuItem>
          </button>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const NAV_LINKS = [
  { href: '/projects', label: 'Projects' },
  { href: '/epds', label: 'EPD library' },
  { href: '/verify', label: 'Verify' },
  { href: '/help', label: 'Help' }
];

function MobileMenu() {
  const [open, setOpen] = useState(false);
  const { data: user } = useSWR<User>('/api/user', fetcher);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  async function handleSignOut() {
    setOpen(false);
    await signOut();
    mutate('/api/user');
    router.push('/');
  }

  const linkClass = (href: string) =>
    `flex items-center rounded-lg px-3 py-3 text-base font-medium ${
      pathname === href || pathname.startsWith(href + '/')
        ? 'bg-gray-100 text-gray-900'
        : 'text-gray-700 hover:bg-gray-50 hover:text-gray-900'
    }`;

  return (
    <div className="sm:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="mobile-menu"
        aria-label={open ? 'Close menu' : 'Open menu'}
        className="-mr-2 inline-flex size-10 items-center justify-center rounded-lg text-gray-700 hover:bg-gray-100"
      >
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </button>

      {open && (
        <>
          <div
            className="fixed inset-x-0 top-[65px] bottom-0 bg-gray-900/20"
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <div
            id="mobile-menu"
            className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-gray-200 bg-white px-4 pb-5 pt-2 shadow-lg"
          >
            <nav className="flex flex-col">
              {NAV_LINKS.map((l) => (
                <Link key={l.href} href={l.href} className={linkClass(l.href)}>
                  {l.label}
                </Link>
              ))}
              {!user && (
                <Link href="/pricing" className={linkClass('/pricing')}>
                  Pricing
                </Link>
              )}
            </nav>

            <div className="mt-3 border-t border-gray-200 pt-3">
              {user ? (
                <div className="flex flex-col">
                  <div className="flex items-center gap-3 px-3 py-2">
                    <Avatar className="size-8">
                      <AvatarFallback>
                        {(user.name || user.email).charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      {user.name && (
                        <p className="truncate text-sm font-medium text-gray-900">{user.name}</p>
                      )}
                      <p className="truncate text-sm text-gray-500">{user.email}</p>
                    </div>
                  </div>
                  <Link href="/settings/mcp" className={linkClass('/settings/mcp')}>
                    <Plug className="mr-3 size-4" />
                    MCP access
                  </Link>
                  <Link href="/dashboard" className={linkClass('/dashboard')}>
                    <Home className="mr-3 size-4" />
                    Team & billing
                  </Link>
                  <form action={handleSignOut}>
                    <button
                      type="submit"
                      className="flex w-full items-center rounded-lg px-3 py-3 text-base font-medium text-gray-700 hover:bg-gray-50 hover:text-gray-900"
                    >
                      <LogOut className="mr-3 size-4" />
                      Sign out
                    </button>
                  </form>
                </div>
              ) : (
                <Button asChild className="w-full rounded-full" size="lg">
                  <Link href="/sign-in">Sign in</Link>
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Header() {
  return (
    <header className="relative z-50 border-b border-gray-200 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex justify-between items-center gap-4">
        <Link href="/" className="flex min-w-0 items-center">
          <Leaf className="h-6 w-6 shrink-0 text-[#1baf7a]" />
          <span className="ml-2 truncate text-lg font-semibold text-gray-900">CarbonArchitect AI</span>
        </Link>
        <div className="hidden items-center space-x-4 sm:flex">
          <nav className="flex items-center gap-4 text-sm font-medium text-gray-700">
            {NAV_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className="hover:text-gray-900">
                {l.label}
              </Link>
            ))}
          </nav>
          <Suspense fallback={<div className="h-9" />}>
            <UserMenu />
          </Suspense>
        </div>
        <Suspense fallback={<div className="size-10 sm:hidden" />}>
          <MobileMenu />
        </Suspense>
      </div>
    </header>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex min-h-screen flex-col overflow-x-clip">
      <Header />
      {children}
    </section>
  );
}
