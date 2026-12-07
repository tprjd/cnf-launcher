// SPDX-License-Identifier: GPL-3.0-or-later
import { pageNames, type Navigation } from './navigation';
import type { Page } from '../types';
import './page-back-link.css';

export function PageBackLink({ navigation, fallback }: { navigation: Navigation; fallback?: Page }) {
  const destination = navigation.opener ?? fallback;
  if (!destination) {
    return null;
  }
  return (
    <a
      className="page-back-link"
      href={'#' + destination}
      onClick={(event) => navigation.back(destination, event)}
    >
      <span aria-hidden="true" />
      Back to {pageNames[destination]}
    </a>
  );
}
