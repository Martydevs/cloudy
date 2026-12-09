# Spec Delta

## Purpose

Keep team members' media playing and controllable while they navigate between Cloudy dashboard pages.

## ADDED Requirements

### Requirement: YouTube playback continues across navigation
The system SHALL preserve a started YouTube player and its playback position when navigating between dashboard pages, presenting it in the existing YouTube tray outside its video page and in the full player on that page.

#### Scenario: Navigate away while playing
- **WHEN** a user plays a YouTube video and navigates to another dashboard or calendar page
- **THEN** the same video continues without restarting and the tray displays its player and a way to return to the video page

#### Scenario: Return to the video
- **WHEN** the user returns to the playing video's page
- **THEN** the full player displays the ongoing playback without a duplicate player or restart

#### Scenario: Close or replace the player
- **WHEN** the user closes the tray player or starts a different video
- **THEN** the prior player stops and no duplicate playback remains

#### Scenario: Playback is not started
- **WHEN** a user opens a video without starting playback and navigates away
- **THEN** no video playback tray is created

### Requirement: Soundboard playback persists across navigation
The system SHALL preserve all concurrently playing short effects and the long-audio track when navigating between dashboard pages and SHALL provide a compact audio tray at the bottom right on desktop and above mobile navigation on small screens.

#### Scenario: Overlapping effects survive navigation
- **WHEN** multiple short effects play and the user leaves Soundboard
- **THEN** all continue playing and each is available in the audio tray for pause, resume and stop

#### Scenario: Long audio plays during navigation
- **WHEN** a long audio track is playing and the user leaves its player page
- **THEN** it continues at its current position and its tray provides playback and close controls

#### Scenario: Playing sounds end or are closed
- **WHEN** an effect finishes or a user stops it
- **THEN** it leaves the active tray list without interrupting other audio

#### Scenario: Long and short audio coexist
- **WHEN** short effects and a long track are active together
- **THEN** the tray exposes controls for both without changing their independent volume behavior

### Requirement: Background playback requires no special action
The Soundboard detail page SHALL NOT display a separate “Reproducir en segundo plano” action; playing audio continues when the user navigates normally.

#### Scenario: Navigate away from the full player
- **WHEN** a user starts audio using the full player and navigates elsewhere
- **THEN** playback continues and the tray appears without a separate background-play action

### Requirement: Trays remain usable and session-bound
Playback trays SHALL coexist with download, presentation and selection controls, support keyboard and accessible labels, and stop playback when the user's session ends.

#### Scenario: Multiple trays on a narrow screen
- **WHEN** media, download or presentation trays are open at a 360 px viewport
- **THEN** controls remain reachable without horizontal page scrolling or overlapping navigation and selection controls

#### Scenario: Session ends during playback
- **WHEN** the user signs out or loses access while media is playing
- **THEN** all media stops and its playback trays close, including if earlier asynchronous operations finish later

#### Scenario: Navigation is canceled
- **WHEN** a navigation attempt is canceled
- **THEN** playback remains on the current page without restarting or displaying duplicate controls

#### Scenario: Playback fails
- **WHEN** a media player cannot load or play
- **THEN** the user can identify the failure and access an appropriate retry or close action without a false playing indication
