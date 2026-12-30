'use client';

import React from 'react';
import { BrokenPage } from '@/components/brand/broken-page';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

/** Around the whole app: something outside the open page broke, like the menu. */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) return <BrokenPage error={this.state.error} className="min-h-visible bg-[var(--color-bg-primary)]" />;
    return this.props.children;
  }
}
