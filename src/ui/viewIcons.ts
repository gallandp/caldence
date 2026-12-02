/** Simple line icons of the views (24×24, stroke = currentColor), shared by the sidebar and Help. */
export const VIEW_ICONS = {
  calendar:
    'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v4M16 3v4',
  load: 'M5 20V11M10 20V5M15 20v-7M20 20V8',
  meetings: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  team: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
  /** The line's staff (#394): people with a contract line. */
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM3 21v-1a6 6 0 0 1 12 0v1M16 8h6M16 12h6M18 16h4',
  /** Staffing (#394): a list with a tick. */
  staffing: 'M4 6h11M4 11h7M4 16h9M15 15l3 3 4-6',
  /** Skills (#592): tags on a line. */
  skills: 'M4 4h7l9 9-7 7-9-9zM8 8h.01',
  /** The matrix (#396): line teams × products. */
  matrix: 'M4 4h16v16H4zM4 9.5h16M4 14.5h16M9.5 4v16M14.5 4v16',
  settings: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4',
  templates: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 16.5h7M16.5 13v7',
  exchange: 'M7 7h13l-4-4M17 17H4l4 4',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01',
} as const;

export type ViewId = keyof typeof VIEW_ICONS;

/** The area's page has the area marker (layers), not the people of a team. */
export const AREA_ICON = 'M12 4l8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4';

/** The organisation's page has its marker, a building (#313). */
export const ORG_ICON =
  'M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 10h4a1 1 0 0 1 1 1v10M3 21h18M8 8h3M8 12h3M8 16h3';

/** A line unit's page has the line marker, a small org chart (#316). */
export const LINE_ICON =
  'M10 3h4v4h-4zM12 7v4M6 13v-2h12v2M4 13h4v4H4zM16 13h4v4h-4zM10 13h4v4h-4zM12 11v2';
