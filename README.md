# I-SHOOT MO, I-SHOOT MO: SMART BEANBAG TOSS

TeamBang final technical documentation. Download the [Word report](docs/ishoot%20mo.docx) or [print-ready PDF](docs/ishoot%20mo.pdf) for the full wiring and exhibit photo sections.

## 1 Project Overview

I-Shoot Mo, I-Shoot Mo is a smart beanbag toss cabinet for a school carnival booth. Three illuminated holes are worth 10, 20, and 30 points. An ESP32 runs the game and sends its state to a web app that visitors can open on a phone or computer. The app shows scores, saves eligible rounds, and turns throw and sensor readings into practice guidance and maintenance alerts.

### Problem and objectives

Manual scoring slows down a booth when several players are waiting. A score alone gives players little guidance about where to improve. Operators also need a way to spot a blocked or unstable sensor before it affects another round. We built the cabinet to automate scoring, give local feedback, and keep the web dashboard in sync. Players use the game and practice screens. Booth operators use Board Check and the correction control during play.

### Requirements and constraints

| ID | Requirement | Acceptance condition |
|---|---|---|
| FR1 | Record and score throws. | The correct hole earns 10, 20, or 30 points. A wrong hole or manual miss earns zero. |
| FR2 | Support three single-player games. | Six-throw, timed, and Memory rounds end under their respective rules. |
| FR3 | Synchronize the cabinet and web app. | The dashboard reflects cabinet state and shows the result of a web control command. |
| FR4 | Provide three Intelligent System features. | Practice level changes with accuracy, the coach explains its recommendation, and Board Check identifies a flagged hole. |
| FR5 | Correct a false hit. | Remove the awarded points and record the throw as a miss while keeping the number of throws used. |
| NFR1 | Keep basic play available during a Wi-Fi interruption. | The cabinet continues accepting its buttons and updating score locally. |
| NFR2 | Scope account history and control access. | The game code gates web controls. A signed-in player sees their own saved rounds. |

The build uses one shared cabinet, 3.3 V logic, and a 2.4 GHz Wi-Fi network for online play. VS is a two-player match played in turns on that cabinet.

## 2 System Design

### System diagram

![System diagram linking the cabinet, ESP32, Vercel API, Supabase and dashboard](docs/system-diagram.png)

### Data flow

1. **Capture the input.** The firmware reads the IR sensor for each hole and the three physical buttons. It records a throw as the aimed target, the detected hole or `0` for a miss, and elapsed milliseconds since the round started.
2. **Update local play.** The ESP32 applies the game rule, changes the score or remaining time, and updates the target lights, OLED, and buzzer. Each hole has its own input state so it can rearm when it clears.
3. **Synchronize the cloud.** A background task sends a board snapshot, sensor counters, recorded attempts, and command acknowledgements to the API over HTTPS. The API validates the report, saves the data to Supabase, and returns any queued command.
4. **Refresh the dashboard.** Supabase Realtime sends a notification when state or commands change. The browser and cabinet fetch the data through their API routes. Periodic requests keep synchronization available when a live notification is missed.
5. **Apply the decision.** The API computes the three Intelligent System outputs. Starting a signed-in Practice round sends the calculated difficulty level to the cabinet. Coaching and Board Check appear on the dashboard.

### Level 1 Data Flow Diagram

![Level 1 data flow diagram showing how the ESP32, game API, and dashboard exchange gameplay data and commands](docs/data-flow-diagram.png)

D1 holds the latest board state and pending command or receipt. D2 groups the saved round and leaderboard records. The API reads each signed-in player’s eligible rounds to calculate Practice Difficulty and coaching. Board Check uses the latest sensor readings. Web actions pass through the API before the ESP32 applies them.

## 3 Hardware Setup

### Parts and pin assignments

| Component | ESP32 connection | Function |
|---|---|---|
| WEMOS LOLIN32 ESP32 | Micro-USB power and programming | Runs scoring, timing, feedback, and Wi-Fi. |
| Three active-low IR sensors | 10 point GPIO34, 20 point GPIO35, 30 point GPIO32 | Detect an object in each hole. |
| Three target LEDs and 220 Ω resistors | 10 point GPIO25, 20 point GPIO26, 30 point GPIO27 | Indicate the current target or show the Memory sequence. |
| Three momentary buttons | START/MODE GPIO18, RESET GPIO19, MISS GPIO23 | Provide local controls. Each button closes to GND. |
| SH1106 OLED, 128 × 64 | I²C SDA GPIO21, SCL GPIO22 | Shows the ready screen, score, timer or throws, and result. |
| Three-pin active-low buzzer | SIG GPIO33 | Gives game and countdown cues. |

The cabinet also uses lightweight beanbags, a target enclosure, hookup wires, and a Micro-USB data cable. Connect all module grounds to ESP32 GND. Use 3.3 V-compatible modules and a separate series resistor for each LED. GPIO34 and GPIO35 are inputs and require a stable signal from the sensor circuit.

### Wiring diagram and assembly

![Cabinet wiring diagram](creation/wiring/00-full-assembly.png)

The IR modules connect to the 3.3 V rail, common ground, and one input per hole. The buttons close to ground and use the ESP32’s internal pull-ups. The display shares the 3.3 V and ground rails and communicates over I²C. Each target LED has a separate resistor. Follow the labels on the actual module when the connector order differs from the drawing.

## 4 Software Architecture

### Code structure

| File | Role |
|---|---|
| `ishootmo_code.ino` | Runs the round state machine, reads inputs, drives the outputs, and applies web commands. |
| `online.h` | Packages board snapshots and rounds, sends HTTPS reports, handles command acknowledgements, and buffers rounds in RAM. |
| `web-app/server/game.js` | Validates reports and requests, authenticates sessions, and routes commands. |
| `web-app/server/store.js` and `web-app/supabase/` | Access player, round, board, and ranking data. Database functions manage command queuing and synchronization. |
| `web-app/server/intelligence.js` | Computes `playerInsights()` and `boardHealth()` for the dashboard. |
| `web-app/public/` | Renders the responsive dashboard and controls. Handles live updates and game sounds. |

Both firmware files are in `creation/code/ishootmo_code/`.

### Game rules

| Mode | Round behavior |
|---|---|
| 6 Throws | Every recorded throw uses one attempt. In Competition each hole is aimed at twice, for a maximum of 120 points. Practice adjusts the target mix. |
| 60 Seconds | Competition runs for 60 seconds with unlimited throws. The target advances on a correct hit. Timed Practice adjusts the duration. |
| Color Memory | Watch the sequence, then throw in order. The run starts with three hearts. A miss or wrong hole ends the attempt and costs one heart. Retry or Reset Level replays the same pattern. A perfect attempt advances through ten levels. |

The score correction changes the recorded hit to a miss and subtracts its points. In Memory, this can also cost a heart and end the attempt. The original toss is counted once. In 6 Throws and 60 Seconds, VS alternates between two players and displays the winner or a tie. VS results stay outside player history and the leaderboard.

### Intelligent System decision rules

#### Adaptive Practice Difficulty

Level 2 is the starting level until six Practice throws are available. Within the account’s recent completed history, the app uses up to six Practice rounds from 6 Throws and 60 Seconds. It computes `r = correct hits ÷ attempts`. A wrong hole or miss adds an attempt without adding a hit.

The three fuzzy membership weights each range from 0 to 1. `clamp` clips its input to that range. More than one weight can be positive for the same hit rate.

| Membership | Weight before clipping |
|---|---|
| Struggling `S` | `(0.62 − r) ÷ 0.37` |
| Steady `M` | `min((r − 0.25) ÷ 0.30, (0.90 − r) ÷ 0.35)` |
| Confident `C` | `(r − 0.55) ÷ 0.35` |

The app rounds `(S + 2 × M + 3 × C) ÷ (S + M + C)` to choose the next Practice level.

| Level | Example accuracy | 6 Throws target mix | Timed Practice |
|---|---|---|---|
| 1 | 2 correct out of 6 | Four 10s, one 20, one 30 | 75 s |
| 2 | 4 correct out of 6 | Two of each target | 60 s |
| 3 | 5 correct out of 6 | One 10, one 20, four 30s | 45 s |

#### Personalized Coach

The coach compares correct hits with aimed attempts for each hole across up to 18 recent completed rounds. A hole qualifies after three aimed attempts. The system recommends the qualifying hole below 90% with the lowest hit rate. Ties favor the hole with more attempts. It shows the counts behind the recommendation. When all three holes qualify and meet 90%, it encourages the player to keep going.

#### Board Check

The rules check for a disconnected board or unavailable sensor data first, followed by a dropped-data warning. A blockage of at least 2,000 ms triggers a blocked-hole warning. Otherwise, six short pulses of less than 35 ms within six seconds trigger a rapid-switching warning. The card names the affected hole. Staff inspect the physical cause.

## 5 Cloud and Dashboard Configuration

### Deployments and storage

Vercel hosts the browser files and the Node.js game API. Supabase stores the latest cabinet state in `ishoot_board`, completed round records in `ishoot_rounds`, player credentials in `ishoot_players`, and eligible guest scores in `ishoot_guest_scores`. The full endpoint accepts a device report at `/api/game?action=device`. Joined browsers use the same API for authenticated state and control actions.

The cabinet sends event-driven snapshots when gameplay changes. While playing, the network task also checks at roughly 850 ms intervals when no earlier wake-up occurs. Idle checks use a longer interval. Actual update time depends on Wi-Fi, network transit, and server response. The app considers the board online when a report arrived within the previous 17 seconds.

### Dashboard and notification setup

The dashboard shows the board connection, active game, score, time or throws remaining, and play controls. Signed-in players can open Practice level, Your coach, Your stats, and the 60-second leaderboard. Board Check is visible to joined players. It issues in-app warnings for blocked holes, rapid sensor switching, or possible missing rounds. Supabase Realtime supplies state and command notifications while the API remains the channel for fetching details.

![Connected Color Memory results and retry control](docs/dashboard-memory-results.png)

Live demo test link [Open the I-Shoot Mo web app](https://i-shoot-mo.vercel.app/).

## 6 Testing Results

### Recorded checks and outcomes

The test log draws on recorded cabinet sessions, the team’s Intelligent Systems report, and the current code checks. The exhibit photos document the booth setup and demonstration.

| ID and type | Expected result | Recorded result | Status |
|---|---|---|---|
| T1 Functional FR1 | Six correct Competition throws score 120. | Serial output showed six hits, two per hole, and 120 points. | Pass |
| T2 Integration FR2 and FR3 | A Memory miss ends the attempt and costs a heart. | The cabinet reported 3, 2, 1, then 0 lives. Retry and Reset Level kept the remaining lives. | Pass |
| T3 Decision rules FR4 | Match the expected level, coaching tip, and warning. | The team reported 6 of 6 Practice, 5 of 5 coach, and 6 of 6 Board Check cases matched. | Pass |
| T4 Edge case FR5 | Change a false hit to a miss with the same throw count. | The firmware check removed the points and preserved five throws left after one toss. | Pass |
| T5 Connectivity FR3 | Reconnect to the API after restarting the ESP32. | The API reported the cabinet ready with zero throws used after upload. | Pass |
| T6 Security NFR2 | Require join access and keep personal histories separate. | Automated checks confirmed the game access gate and account history isolation. | Pass |

### Issue and resolution

An IR sensor could register a beanbag that brushed a hole and failed to enter it. The correction control originally consumed another throw. The updated firmware revises the existing attempt to a miss, subtracts its score, and leaves the throw count intact. Each sensor rearms independently once its input clears.

### Verification scope

The cabinet restart check verifies reconnection after upload. Venue Wi-Fi outage recovery, end-to-end latency, and field sensor false-alarm rates remain follow-up measurements.

## 7 Security and Privacy Notes

### Applied safeguards

- **Encrypted connections.** The ESP32 uses HTTPS with certificate verification. The browser uses HTTPS for game requests and secure WebSockets for Realtime notifications.
- **Separate access credentials.** The cabinet uses a dedicated device token. An eight-hour signed game-code session gates web state and controls. The server checks the request origin for browser POST requests.
- **Server-side secrets.** The Supabase secret key stays in the server environment. The ESP32’s Wi-Fi details and device token stay in the ignored `online_config.h`. The repository provides placeholder templates in `online_config.example.h` and `.env.example`.
- **Account protection.** The app uses a username and password, with a unique salt and scrypt for stored password hashes. It limits authentication attempts and uses signed, HttpOnly cookies for sessions. The API derives access to round history from the signed-in player. Database tables enable row-level security.

### Data collected and limitations

The game records usernames or guest nicknames, game mode, scores, aimed and landed targets, and elapsed throw time. It also keeps recent board status and basic sensor timing. Guest competition names and eligible scores may appear on the 60-second leaderboard. VS match results are temporary and stay outside the leaderboard. Use a nickname when displaying scores at a public booth.

A joined guest or signed-in player can mark the last scored hit as a miss. The server and cabinet check the round and attempt before applying a correction. Anyone with the shared game code can therefore access that control while it is available. Clearing a sensor warning still requires a person to inspect the cabinet. A network outage limits the live dashboard, and an overflowing queue or power loss can lose unsent rounds.

## 8 Setup and Usage Instructions

### Assemble and configure

1. With power disconnected, wire the ESP32, three sensors, three LEDs, buttons, buzzer, and OLED using the pin table. Use a common GND and verify sensor outputs before connecting. Keep signals within the board’s 3.3 V logic range.
2. Install Arduino IDE, the Espressif ESP32 board package, Adafruit GFX Library, Adafruit SH110X, and their dependencies. For the online build, install WebSockets by Markus Sattler, version 2.7.2 or later. Select **WEMOS LOLIN32** and the board’s port.
3. For a new Supabase project, apply `schema.sql`, `players.sql`, and `live.sql` from `web-app/supabase/` in that order. Set `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SUPABASE_PUBLISHABLE_KEY`, `PLAYER_ACCESS_CODE`, and `DEVICE_TOKEN` in Vercel. Choose a game code of at least 12 characters and a separate device token of at least 32 characters. Deploy `web-app/` and allow the matching Supabase WebSocket origin in `vercel.json` if the project changes.
4. Copy `online_config.example.h` to `online_config.h`. Enter the cabinet’s 2.4 GHz Wi-Fi details, the Vercel HTTPS URL, and the same device token. Compile and upload `ishootmo_code.ino` with a Micro-USB data cable.
5. Open Serial Monitor at 115200 baud. Check the OLED shows the ready screen. For online play, wait for `WEB: board connected`, open the web app, and enter the game code. Confirm the dashboard reports the board connected.

### Operate the cabinet

- **Local play.** Tap START/MODE to cycle games while idle. Hold for about 0.9 seconds to start. Use MISS once when the bag misses every hole. RESET clears a regular round. For an active cabinet-started Memory level, RESET replays the pattern.
- **Online play.** Start from the app to attach completed rounds to a signed-in account. Choose Practice or Competition and select the game. During play, use Miss only for an unrecorded throw. Use Mark last hit as miss when the sensor credited a false hit. In Memory, use Retry Level after a mistake or Reset Level during the attempt.
- **Connection check.** If the dashboard stops updating, check cabinet power, 2.4 GHz Wi-Fi, and Serial Monitor. Local controls still run the game while the network reconnects. Check the flagged hole when Board Check reports a blockage or rapid pulses.

## 9 Repository and Exhibit Evidence

### Source repository

The project repository contains the firmware, web app, SQL scripts, wiring diagrams, and test code. Start with the [web app guide](web-app/README.md) for hosted configuration, the [hardware diagnostics](tests/hardware/README.md) for component checks, and the [assembly guide](creation/I-Shoot-Mo_ESP32_Complete-Build-Guide.pdf) for cabinet construction.

[I-Shoot Mo GitHub repository](https://github.com/Dyyjishayahhh/SMART-BEAN-BAG-TOSS---IOT)

[Recorded live demo walkthrough](https://drive.google.com/drive/folders/1e3D-3N7VRIBoV8VwBt6VvN5qTzathFhG?usp=sharing). Google Drive may require access.

### Project references

- Edan A. Belgica. *IoT System Design and Project Development*. Cavite State University, Bacoor City Campus, 2026. Sections 5.2 and 7.2 specify the technical documentation and rubric.
- TeamBang. *Intelligent Systems Technical Documentation*. November 25, 2026. The report records rule evaluation, a saved Practice round, and sensor observations.
- TeamBang. *I-Shoot Mo source repository*. Firmware, pin diagrams, web application code, database scripts, and regression checks.
