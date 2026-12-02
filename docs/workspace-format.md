# Workspace format

A Caldence workspace is one JSON file, usually named like `plan.caldence.json`. It holds everything you plan: settings, roles, people, categories, teams, areas and their meetings. The current schema version is `8`.

Caldence 2, built on the branch `release/v2` and served at `/v2/` (#344), writes *format 2*: `schemaVersion` is 1000 plus the schema it is based on (for example `1008`). Caldence 1.x does not open such a file and says that it belongs to Caldence 2, so the new data is never dropped on save. Caldence 2 opens files of both formats.

## Fields

| Field | Type | Meaning |
| --- | --- | --- |
| `schemaVersion` | integer | Schema version of the file (`8`). |
| `id` | string | Stable id of the workspace (a UUID); used for stable ids in calendar exports. |
| `settings` | object | See below. |
| `roles` | list of `{ id, name, colour, owner? }` | Roles such as Product Owner. `colour` is `#rrggbb`. Optional `owner` (`business` or `technical`) marks the role as one half of an owner tandem: whoever holds it in a team is that team's business or technical owner (for example Product Owner), in an area the area's (for example platform owner). |
| `people` | list of `{ id, name }` | People. A person can be a member of several teams. |
| `categories` | list of `{ id, name, colour }` | Event categories. |
| `customRegions` | list of regions | Region files imported into this workspace (see [region-format.md](region-format.md)). An id must not equal a built-in region id or another imported one. |
| `teams` | list of teams | See below. |
| `areas` | list of areas | Groups of teams (shown as "Bereich" / "Area" by default). See below. May be empty. |
| `organisation` | object, optional | The organisation the file maps, the top of the tree organisation → areas → teams: `{ "name": "Nordwind GmbH" }` (a string of at most 200 characters). One file is one organisation; without this entry the app shows the level's name ("Organisation"). Older app versions ignore it. |
| `lineUnits` | list, optional | The line organisation (Caldence 2, #315), see below. |
| `skillFamilies` | list of `{ id, name }`, optional | Skill families, e.g. one shared by a platform and a specialist group. Names are unique in the file (ignoring case). |
| `skills` | list of `{ id, name, familyId }`, optional | Skills, each in one family. Names are unique in the file. |
| `companies` | list of `{ id, name }`, optional | Affiliated companies of a group; a person attribute, not a level. With one or no company the app shows no company. Names are unique. |
| `assignments` | list, optional | People staffed on a team's demand, see below. |
| `view` | object, optional | Where the app was looking when the file was saved: `unit` (id of the selected team or area, or `@organisation` for the organisation), `page` (`calendar`, `load`, `meetings`, `team`, `templates`, `settings`, `exchange` or `help`) and `areaPage` (`structure` or `overview`). All three are optional strings of at most 64 characters; unknown or malformed values are ignored (a malformed `view` does not keep the file from opening). Opening a file does not go back there: it lands on the first area's overview, or on the Calendar without an area. A reload of the autosave in the same browser comes back to `unit` and `page`; an area page and the organisation page open on their overview. Choosing another view does not count as a change to save; the autosave follows it, also after presenting. |

All ids (the workspace `id` and the ids of roles, people, categories, teams, areas, cycles, milestones and events) are 1 to 64 characters from `A–Z`, `a–z`, `0–9`, `.`, `_` and `-`, and unique within their list. A file with any other id is rejected. Dates are `YYYY-MM-DD`, times `HH:MM`, both local; durations are whole minutes.

### Line organisation (Caldence 2)

These fields came with Caldence 2 (#315) without a new schema version: format 2 already keeps 1.x from opening such files. All of them are optional; files without them open unchanged.

A **person** may have `lineUnitId` (the line unit they belong to), `contractFte` (0.1 to 1.0; missing means 1.0), `skillIds` (skill ids, each once), `skillLevels` (skill id → experience level id, only for skills in `skillIds`, #593), `companyId` and `pseudonymous: true` (only with `lineUnitId`: the person stands for a real person kept in a separate line file, #333). There is no personnel number and no free text about a person in the file.

A **line unit** is `{ id, name, parentId?, managerPersonId?, skillFamilyId? }`. Units without `parentId` hang under the organisation; the tree has at most three levels and no cycles. A unit with sub-units is shown as a *Fachgruppe* (specialist group), one without as a *Linienteam* (line team); `settings.lineLevelNames` `{ group, team }` gives them own names. An **area** may name its skill family (`skillFamilyId`). `experienceLevels` is a list of `{ id, name }` (#593), lowest first, the same for all skills; without it skills have no levels.

A **team** may list `demands`: `{ id, skillId?, fte, roleId }`, what it needs from the line, e.g. 2.0 FTE Java in the development team role. Without `skillId` it is a role-only demand ("Scrum Master · 0.5"). Ids are unique within the team; `fte` is above 0 and at most 100.

An **assignment** is `{ id, personId, teamId, demandId, fte }`: the person is staffed on the team's demand. It is a normal team membership too: the team's `members` must hold the person in the demand's role, and their `memberHours` there are the hours; `fte` is those hours ÷ `settings.hoursPerWeek` and follows them when the hours change. At most one assignment per person and team (another role in the same team stays a plain membership). An overridden context-switch hint is kept on the membership (`contextOverrides` of the team, #321), so it covers assignments too. Assignments have no dates: a what-if for the next quarter is a copy of the file.

**Figures.** *Free FTE* is `contractFte` minus all of the person's hours in all teams and areas ÷ `hoursPerWeek`, whether they come from an assignment or not; below 0 the person is overbooked. With `contractFte` the weekly-hours flag uses `contractFte × hoursPerWeek` as the person's limit.

**Data rules.** Presenting never shows the names of people with a line unit. Exports leave out line units, companies, contracts and skills unless *Include line data* is ticked for the Excel export; calendar files never contain them. Templates carry no people, skills, companies, demands or assignments. Deleting a demand ends its assignments; deleting a skill removes it from people and demands; deleting a family deletes its skills; deleting a company, a person or a line unit clears what refers to it (sub-units move up).

The words the UI uses for these fields are in the [glossary](glossary.md#line-organisation-and-staffing-caldence-2-314); what the file means for privacy is in the [README](../README.md#privacy) and the app's Help.

### `settings`

| Field | Type | Meaning |
| --- | --- | --- |
| `locale` | `"de"` or `"en"` | Language of the app while the browser has none chosen. Switching the language in Settings is stored in the browser, not in the file. |
| `region` | string | Id of a built-in or imported region. An unknown id still loads, but then no holidays are used. |
| `timezone` | string | IANA time zone, for example `Europe/Berlin`. |
| `workdays` | list of 1-7 | Working weekdays, Monday is 1, Sunday is 7. Not empty, no duplicates. |
| `hoursPerWeek` | number | Default working hours per week, above 0. A team member without an entry in `memberHours` has these hours. The app also uses them as the weekly limit: a person whose hours in all teams and areas add up to more is flagged, and adding a person to one more team proposes the hours left. |
| `horizon` | `{ from, to }` | Planning period; `to` is not before `from`. |
| `skipHolidays` | boolean | Skip meetings that fall on a public holiday. |
| `thresholds` | `{ warnFactor, maxFte, contextSwitch? }` | Both above 0. `maxFte` is the one limit for meetings: a share of a person's weekly hours (0.6 = 60 %, shown in percent in Settings). `warnFactor` flags a load spike: a week above this many times the usual load. `contextSwitch` (optional, Caldence 2, an integer from 2 to 50, default 3): from this many teams a person gets a context-switch hint (#321). |
| `hourlyRate` | number, optional | Euros per person and hour, above 0. With it, Meetings and Meeting load show what meetings cost; without it, no costs are shown. |
| `levelNames` | object, optional | What the workspace calls its two levels (an area and its teams). Either `{ "preset": … }` with one of `area` (Bereich/Team), `department` (Abteilung/Team), `platform` (Plattform/Produkt), `chapter` (Chapter/Unit), `train` (Release Train/Team), or own names `{ "area": "Cluster", "team": "Squad" }`, both non-empty; own names may add `"organisation": "Konzern"` for the top level (non-empty; without it "Organisation"). Without it: `area`. |
| `lineLevelNames` | `{ group, team }`, optional | Caldence 2: own names for the two kinds of line unit, a unit with sub-units (default *Fachgruppe* / specialist group) and one without (default *Linienteam* / line team). Both are non-empty strings. |

### Team

| Field | Type | Meaning |
| --- | --- | --- |
| `id`, `name` | string | Identity and display name. |
| `templateId` | string, optional | Id of the template the team was created from. |
| `cadence` | `{ kind, lengthWeeks, start }` | `kind` is `sprint`, `flow` or `pi`; `lengthWeeks` is an integer from 1; `start` is a date. |
| `members` | list of `{ personId, roleId }` | A person in a role. The same pair must not appear twice. |
| `memberHours` | object | Weekly working hours of a person in this team, by person id, from 0 to 168. A member without an entry has `settings.hoursPerWeek`. |
| `demands` | list, optional | Caldence 2 (#318): what the team needs from the line, see [Line organisation](#line-organisation-caldence-2). At most 50 per team. |
| `contextOverrides` | object, optional | Caldence 2 (#321): context-switch hints overridden on purpose, by person id, each `{ teams, reason? }`. `teams` (integer from 2) is the number of teams the person was in when the hint was overridden; `reason` (optional, at most 200 characters) is about the work or the planning, never about the person. The override is dropped as soon as the person leaves the team, their roles or hours in it change, or their number of teams changes. A change to `settings.hoursPerWeek` keeps it. Never part of a template; a template file with it is refused. |
| `assumptions` | object of numbers | Named values (for example `Number of developers`) that scale meeting durations. |
| `cycles` | list of `{ id, name, milestones }` | `milestones` is a list of `{ id, name, date }`. |
| `events` | list of events | The recurring meetings. |
| `ownerMode` | string, optional | Which owners the team wants: `both` (a tandem of business and technical owner, the default when missing), `business` or `technical`. Only a missing wanted owner counts as a gap; an owner of the other half stays a member. |

### Area

An area groups several teams into one unit, for example a department or a release train. It is shaped like a team, without assumptions. Areas do not nest.

| Field | Type | Meaning |
| --- | --- | --- |
| `id`, `name` | string | Identity and display name. The id must not equal a team id. |
| `teamIds` | list of team ids | The teams in the area. A team belongs to at most one area. |
| `cadence` | `{ kind, lengthWeeks, start }`, optional | Reference cadence of the area, for example a planning interval of 10 weeks. Without it, the area's meetings cannot use the `cadence-day` rule. |
| `members` | list of `{ personId, roleId }` | People with a role at area level, for example head of area. The same pair must not appear twice. |
| `memberHours` | object | Weekly hours of a person in the area, by person id, from 0 to 168. Unlike in a team, a person without an entry has **0 hours** in the area: area time comes on top of team time and is set on purpose. |
| `cycles` | list of `{ id, name, milestones }` | As in a team. |
| `events` | list of events | The area's own meetings. |
| `ownerMode` | string, optional | As in a team: which owners the area wants (`both`, `business` or `technical`). |
| `roleLinks` | list of `{ teamId, roleId, teamRoleId }`, optional | Area roles a team calls by another name, for example SAFe's "Agile Team" held by a Scrum team's "Developers". A meeting that invites `roleId` from every team then also invites the people with `teamRoleId` in that team. `teamId` is a team of the area; one link per team and `roleId`; `teamRoleId` differs from `roleId`. A link goes when its team leaves the area. |
| `skillFamilyId` | string, optional | Caldence 2: the skill family of the area; a demand of one of its teams offers the skills of this family first. |

### Event

| Field | Type | Meaning |
| --- | --- | --- |
| `id`, `name` | string | Identity and display name. |
| `categoryId` | string | A category id. |
| `rule` | object | When the meeting happens; see the rule types. |
| `time` | `HH:MM` | Start time. |
| `duration` | integer | Minutes, above 0. |
| `scaling` | `{ base, perUnit, assumption, grid }`, optional | Duration grows with a team assumption: `base` plus `perUnit` per unit of `assumption`, rounded to `grid` minutes. |
| `participants` | list of `{ roleId, share, fromTeams? }` or `{ personId, share }` | Roles and people taking part; `share` is above 0 and at most 1. Only in an area's meetings, `fromTeams: true` invites the role from every team of the area ("Product Owner from every team") instead of the area's own members with that role. In a team's meeting `fromTeams` is an error. `{ personId, share }` invites one person by name, from any team or area; each person at most once per meeting, never together with `roleId`. A person invited by name counts once, with that share, also when one of their roles is invited too. |
| `preparation` | number, 0 to 1 | Preparation time as a fraction of the duration. |
| `onSite` | `{ travel }`, optional | The meeting takes place on site; without it, it is remote. `travel` is an integer of minutes, 0 to 1440: the travel time there and back of everyone attending, per occurrence. It counts in load and costs like the meeting itself, weighted by `share`, but preparation does not grow it. |

## Rule types

Weekdays are numbers from 1 (Monday) to 7 (Sunday).

| Type | Example | Meaning |
| --- | --- | --- |
| `weekly` | `{ "type": "weekly", "weekday": 1 }` | Every week on that weekday. |
| `weekdays` | `{ "type": "weekdays", "weekdays": [1, 2, 3, 4, 5] }` | Several weekdays; not empty, no duplicates. |
| `every-n-weeks` | `{ "type": "every-n-weeks", "weekday": 3, "n": 2, "anchor": "2027-01-06" }` | Every `n` weeks, counted from the `anchor` date. |
| `monthly-nth-weekday` | `{ "type": "monthly-nth-weekday", "weekday": 2, "nth": -1 }` | The `nth` (1 to 5, or -1 for the last) weekday of each month. |
| `cadence-day` | `{ "type": "cadence-day", "day": 0 }` | A day of each cadence period; 0 is the start day and the day must lie within `lengthWeeks`. In an area it needs the area's own `cadence`. |
| `cycle-milestone` | `{ "type": "cycle-milestone", "cycleId": "cy1", "milestoneId": "m1", "offsetDays": -1 }` | Relative to a milestone of a cycle of the same team or area; the offset is in days and may be negative. |
| `once` | `{ "type": "once", "date": "2027-03-01" }` | A single date. |

## Migrations and versions

Older files (schema 1 to 7) are upgraded when they are opened: schema 2 added `id`, schema 3 added `customRegions`, schema 4 moved a person's `hoursPerWeek` to `memberHours` of their teams, split evenly (40 hours in two teams become 20 in each), schema 5 added an empty `areas` list, schema 6 lets meetings invite people by name (`{ personId, share }` participants; older files change only their version). Schema 7 lets meetings take place on site with a travel time (`onSite`; older files change only their version). Schema 8 lets an area link its roles to a team's own role names (`roleLinks`; older files change only their version). The optional `organisation` entry came without a new schema version. The upgraded file is written on the next save. A file with a newer schema than the app knows is rejected, so that no data is lost by an older app; update the app instead. Schema 5 files need Caldence 1.33 or newer; to show areas, their level names and their meetings, 1.36 or newer. Schema 6 files need Caldence 1.45 or newer. Schema 7 files need Caldence 1.47 or newer. Schema 8 files need Caldence 1.48 or newer.

## Limits

A file that goes beyond these limits is rejected with a message naming the field. They keep a shared file from making the app unusable (every view walks the planning horizon day by day for every meeting). They fit about 60 products and 500 people with headroom; the invented line example at that scale (`src/data/examples/line-example.ts`, #323) must open in under 2 s and render every view in under 1 s with the CPU throttled 4× (`tests/e2e/performance.spec.ts`).

| What | Limit |
| --- | --- |
| File size | 5 MB |
| Dates (all of them) | years 1900 to 2200 |
| Planning horizon | at most 5 years (`to` at most the same date 5 years after `from`) |
| Meetings | 1500 in all teams and areas together |
| Teams / areas / roles / categories / people | 150 / 50 / 200 / 200 / 1000 |
| Demands per team / assignments / line units / skill families / skills / companies | 50 / 5000 / 200 / 100 / 500 / 20 |
| Line tree depth | 3 levels |
| Teams per area | 50 |
| Members, cycles, milestones per cycle (teams and areas), assumptions per team | 1000, 100, 100, 50 |
| Imported regions | 20 (each with at most 100 holidays and 500 school holidays of at most a year each) |
| Names and other text | 200 characters (template description: 2000) |
| Hours per week | 168 |
| Cadence length, `every-n-weeks` `n` | 52 weeks |
| `duration`, scaling `base`, `perUnit`, `grid` | 1440 minutes |
| `offsetDays` | -366 to 366 |
| Assumption values | -10000 to 10000 |
| `warnFactor`, `maxFte` | 100, 10 |

If a stored workspace ever keeps the app from starting, open it with `?reset` at the end of the address (for example `https://caldence.de/?reset`). The app then starts with an empty workspace; the stored one is kept in the browser as a backup (`current.bak`) until the next reset or unreadable start.


## Privacy

A workspace file contains names of people, their working hours and your meeting plan; with a line (Caldence 2) also their skills, contracts, companies, line units and commitments, see [privacy in the README](../README.md#privacy) for GDPR and works council notes. Caldence never uploads it. The file lives only where you save it, and a copy is kept in your browser for autosave. Share it only with people who may see this data. To share a team's structure without personal data, export it as a [template](template-format.md) instead.

## Example

```json
{
  "schemaVersion": 8,
  "id": "6f1c1d52-4b0e-4f0a-9a43-0c2f6a1d8e11",
  "settings": {
    "locale": "en",
    "region": "de-sn",
    "timezone": "Europe/Berlin",
    "workdays": [1, 2, 3, 4, 5],
    "hoursPerWeek": 40,
    "horizon": { "from": "2027-01-01", "to": "2027-12-31" },
    "skipHolidays": true,
    "thresholds": { "warnFactor": 1.5, "maxFte": 0.6 }
  },
  "roles": [
    { "id": "r1", "name": "Scrum Master", "colour": "#1d4ed8" },
    { "id": "r2", "name": "Head of area", "colour": "#7e22ce" }
  ],
  "people": [
    { "id": "p1", "name": "Alex" },
    { "id": "p2", "name": "Jordan" }
  ],
  "categories": [{ "id": "c1", "name": "Meetings", "colour": "#15803d" }],
  "customRegions": [],
  "teams": [
    {
      "id": "t1",
      "name": "Team A",
      "cadence": { "kind": "sprint", "lengthWeeks": 2, "start": "2027-01-04" },
      "members": [{ "personId": "p1", "roleId": "r1" }],
      "memberHours": { "p1": 40 },
      "assumptions": {},
      "cycles": [],
      "events": [
        {
          "id": "e1",
          "name": "Daily Scrum",
          "categoryId": "c1",
          "rule": { "type": "weekdays", "weekdays": [1, 2, 3, 4, 5] },
          "time": "09:30",
          "duration": 15,
          "participants": [{ "roleId": "r1", "share": 1 }],
          "preparation": 0
        }
      ]
    }
  ],
  "areas": [
    {
      "id": "a1",
      "name": "Platform",
      "teamIds": ["t1"],
      "members": [{ "personId": "p2", "roleId": "r2" }],
      "memberHours": { "p2": 8 },
      "cycles": [],
      "events": [
        {
          "id": "e2",
          "name": "Scrum of Scrums",
          "categoryId": "c1",
          "rule": { "type": "weekly", "weekday": 3 },
          "time": "14:00",
          "duration": 30,
          "participants": [
            { "roleId": "r1", "share": 1, "fromTeams": true },
            { "roleId": "r2", "share": 1 }
          ],
          "preparation": 0
        }
      ]
    }
  ]
}
```
