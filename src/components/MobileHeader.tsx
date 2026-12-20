'use client';

import Link from 'next/link';

import { BackButton } from './BackButton';
import { useSite } from './SiteProvider';
import { ThemeToggle } from './ThemeToggle';
import { UserMenu } from './UserMenu';

interface MobileHeaderProps {
  showBackButton?: boolean;
}

const MobileHeader = ({ showBackButton = false }: MobileHeaderProps) => {
  const { siteName } = useSite();
  return (
    <header className='md:hidden fixed top-0 left-0 right-0 z-[999] w-full bg-theme-surface/80 backdrop-blur-xl border-b border-theme-border/70 shadow-sm'>
      <div className='h-12 flex items-center justify-between px-4'>
        {/* 左侧：搜索按钮、返回按钮和设置按钮 */}
        <div className='flex items-center gap-2'>
          <Link
            href='/search'
            aria-label='搜索'
            className='w-11 h-11 p-2.5 rounded-full flex items-center justify-center text-theme-muted hover:bg-theme-primary-soft/70 hover:text-theme-primary transition-colors'
          >
            <svg
              className='w-full h-full'
              fill='none'
              stroke='currentColor'
              viewBox='0 0 24 24'
              xmlns='http://www.w3.org/2000/svg'
            >
              <path
                strokeLinecap='round'
                strokeLinejoin='round'
                strokeWidth={2}
                d='M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z'
              />
            </svg>
          </Link>
          {showBackButton && <BackButton />}
        </div>

        {/* 右侧按钮 */}
        <div className='flex items-center gap-2'>
          <ThemeToggle />
          <UserMenu />
        </div>
      </div>

      {/* 中间：Logo（绝对居中） */}
      <div className='absolute top-1/2 left-1/2 max-w-[calc(100%-13rem)] -translate-x-1/2 -translate-y-1/2'>
        <Link
          href='/'
          className='block truncate text-[clamp(1.25rem,6.4vw,1.5rem)] font-bold text-theme-primary tracking-tight hover:text-theme-primary-hover transition-colors'
        >
          {siteName}
        </Link>
      </div>
    </header>
  );
};

export default MobileHeader;
