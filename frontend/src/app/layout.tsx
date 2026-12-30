/**
 * 文件说明：Next.js 应用根布局（加载字体、防闪烁暗黑主题预初始化脚本、ThemeProvider、LanguageProvider 与全局 Context）
 */
import type { Metadata } from 'next';
import { Inter, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { ThemeProvider } from '@/components/ThemeProvider';
import { LanguageProvider } from '@/components/LanguageProvider';
import { AlertProvider } from '@/components/AlertProvider';
import { AuthProvider } from '@/components/AuthProvider';
import { PersistentAppLayout } from '@/components/AppShell';
import { GlobalSelectEnhancer } from '@/components/GlobalSelectEnhancer';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
  weight: ['500', '600', '700', '800'],
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Tracker System App — Financial, Receipt AI & Split Ledger',
  description:
    'Modern SaaS Expense, Income, Friend Splits, Friend Records, And Free AI Receipt Tracker System App.',
};

// 1. 页面首帧渲染前同步亮暗模式（系统默认 Dark Mode），防止刷新时出现白屏闪烁
const themeInitScript = `
(function() {
  try {
    var saved = localStorage.getItem('tracker_theme_mode');
    var mode = (saved === 'light' || saved === 'dark') ? saved : 'dark';
    if (mode === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${jakarta.variable} ${mono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen antialiased">
        <ThemeProvider>
          <LanguageProvider>
            <AlertProvider>
              <AuthProvider>
                <PersistentAppLayout>{children}</PersistentAppLayout>
                <GlobalSelectEnhancer />
              </AuthProvider>
            </AlertProvider>
          </LanguageProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
