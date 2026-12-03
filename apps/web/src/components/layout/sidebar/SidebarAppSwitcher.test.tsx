import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SidebarAppSwitcher } from './SidebarAppSwitcher';
import { LEADFIX_URL } from '../navigation';

describe('SidebarAppSwitcher', () => {
  it('links to LeadFix and opens it safely in a new tab', () => {
    render(<SidebarAppSwitcher collapsed={false} />);
    const link = screen.getByRole('link', { name: /leadfix/i });
    expect(link).toHaveAttribute('href', LEADFIX_URL);
    expect(LEADFIX_URL).toBe('https://leadfix.in/login');
    expect(link).toHaveAttribute('target', '_blank');
    // Prevents the opened tab from reaching back into this window.
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');
    expect(screen.getByText('LeadFix')).toBeInTheDocument();
  });

  it('shows the official LeadFix logo and label, with no secondary line', () => {
    render(<SidebarAppSwitcher collapsed={false} />);
    const logo = document.querySelector('img[src="/leadfix-logo.png"]');
    expect(logo).not.toBeNull();
    expect(screen.queryByText('WhatsApp CRM')).not.toBeInTheDocument();
    expect(screen.queryByText(/switch to interscale chat/i)).not.toBeInTheDocument();
  });

  it('uses the clean bordered tile style with an external-link mark', () => {
    render(<SidebarAppSwitcher collapsed={false} />);
    const link = screen.getByRole('link', { name: /leadfix/i });
    expect(link.className).toContain('bg-white');
    expect(link.className).toContain('border-slate-200');
    expect(link.className).not.toContain('bg-emerald-500');
  });

  it('keeps an accessible name and hides the label text on the collapsed rail', () => {
    render(<SidebarAppSwitcher collapsed />);
    const link = screen.getByRole('link', { name: /leadfix/i });
    expect(link).toHaveAttribute('href', LEADFIX_URL);
    // The label block stays in the DOM (for the mobile drawer) but its wrapper
    // is hidden on the collapsed desktop rail.
    expect(screen.getByText('LeadFix').parentElement?.className).toContain('lg:hidden');
  });
});
