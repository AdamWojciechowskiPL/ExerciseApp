// ExerciseApp/ui/screens/help.js
import { screens } from '../../dom.js';
import { navigateTo } from '../core.js';
import { WORK_KINDS } from '../../training/exerciseProfile.js';

export const renderHelpScreen = () => {
    const screen = screens.help;
    screen.innerHTML = '';
    const html = `
        <div class="help-container">
            <h2 class="section-title">Centrum Wiedzy</h2>

            <div class="help-card highlight">
                <div class="help-header">
                    <span class="help-icon-large">🧠</span>
                    <h3>Jak to działa?</h3>
                </div>
                <p>Aplikacja układa plan na podstawie ankiety i zmienia go według Twoich odpowiedzi o bólu i trudności ćwiczeń. Nie stawia diagnozy i nie zastępuje lekarza ani fizjoterapeuty.</p>

                <div class="logic-block">
                    <h4>🌪️ Zmienne ćwiczenia</h4>
                    <p>Kolejne treningi różnią się doborem ćwiczeń. Każde ćwiczenie możesz też wymienić samodzielnie.</p>
                </div>

                <div class="logic-block">
                    <h4>🛡️ Pytania o ból</h4>
                    <p>Pytamy o ból w skali 0–10 po treningu. Gdy ból rośnie, plan staje się lżejszy. Jeśli szkodzi Ci konkretne ćwiczenie, wybierz „Nigdy” w podsumowaniu albo „Ukryj u mnie” w Atlasie (pod „⋯”). Przy bólu 8/10 i większym nie zaczynaj treningu.</p>
                </div>

                <div class="logic-block">
                    <h4>📏 Limity dawki</h4>
                    <p>„Za trudne” ustawia górny limit: kolejne treningi nie przekroczą dawki, z którą był kłopot. „Za łatwe” ustawia dolny i w razie potrzeby podnosi górny. Po dwóch udanych treningach przy limicie pytamy, czy go podnieść. Limity widać i można je zmienić w Atlasie.</p>
                    <p>Czas serii mierzymy do naciśnięcia przycisku, więc po przerwaniu ćwiczenia naciśnij go od razu.</p>
                </div>

                <div class="logic-block">
                    <h4>🚨 Kiedy przerwać i szukać pomocy</h4>
                    <p>Zadzwoń pod <a href="tel:112">112</a>, gdy pojawi się problem z oddawaniem moczu lub stolca, drętwienie krocza, narastające osłabienie nogi, ból w klatce piersiowej albo utrata przytomności.</p>
                </div>
            </div>

            <div class="help-card">
                <h3>Legenda: Przyciski i Ikony</h3>
                <div class="icon-legend">

                    <div class="legend-item">
                        <div class="icon-box"><svg width="24" height="24"><use href="#icon-swap"/></svg></div>
                        <div class="legend-desc">
                            <strong>Wymień</strong>
                            <p>Zamienia ćwiczenie na inne, dopasowane do Twoich odpowiedzi w ankiecie i sprzętu.</p>
                        </div>
                    </div>

                    <div class="legend-item">
                        <div class="icon-box"><svg width="24" height="24"><use href="#icon-eye"/></svg></div>
                        <div class="legend-desc">
                            <strong>Podgląd Animacji</strong>
                            <p>Zobacz, jak poprawnie wykonać ruch, zanim zaczniesz serię.</p>
                        </div>
                    </div>

                    <div class="legend-item">
                        <div class="icon-box"><svg width="24" height="24"><use href="#icon-cast"/></svg></div>
                        <div class="legend-desc">
                            <strong>Ekran TV (Google Cast)</strong>
                            <p>Przenieś trening na duży ekran. Telefon stanie się pilotem.</p>
                        </div>
                    </div>

                    <div class="legend-item">
                        <div class="icon-box"><svg width="24" height="24"><use href="#icon-shield-check"/></svg></div>
                        <div class="legend-desc">
                            <strong>Regularność (tarcza)</strong>
                            <p>Pokazuje, jak regularnie ćwiczysz. Nie mówi nic o ryzyku urazu.</p>
                        </div>
                    </div>

                    <div class="legend-item">
                        <div class="icon-box"><svg width="24" height="24"><use href="#icon-streak-fire"/></svg></div>
                        <div class="legend-desc">
                            <strong>Seria (ogień)</strong>
                            <p>Kolejne dni z treningiem bez opuszczenia planu. Planowy odpoczynek i dzień zamieniony na wolny nie przerywają serii, a opuszczony trening można odrobić w innym dniu.</p>
                        </div>
                    </div>

                </div>
            </div>

            <div class="help-card">
                <h3>Pasek postępu w treningu</h3>
                <p>Kolor to rodzaj pracy, a grubość to faza: cienki pasek to rozgrzewka i schłodzenie, gruby to część główna. Wypełnione odcinki są już wykonane. Sylwetka wskazuje trenowany obszar ciała.</p>
                ${WORK_KINDS.map(({ id, label }) => `<div class="progress-legend-item"><span class="progress-legend-swatch kind-${id}"></span> <strong>${label}</strong></div>`).join('')}
            </div>

            <div class="help-card">
                <h3>Sterowanie w trakcie treningu</h3>
                <div class="controls-legend">
                    <div class="control-pair">
                        <svg width="24" height="24"><use href="#icon-play"/></svg> <span><strong>Start/Wznów:</strong> Uruchamia licznik czasu.</span>
                    </div>
                    <div class="control-pair">
                        <svg width="24" height="24"><use href="#icon-pause"/></svg> <span><strong>Pauza:</strong> Zatrzymuje czas.</span>
                    </div>
                    <div class="control-pair">
                        <svg width="24" height="24"><use href="#icon-skip"/></svg> <span><strong>Pomiń:</strong> Przechodzi do kolejnego ćwiczenia bez zaliczenia.</span>
                    </div>
                    <div class="control-pair">
                        <svg width="24" height="24"><use href="#icon-info"/></svg> <span><strong>Obróć kartę:</strong> Przełącza widok między animacją a opisem, także w przerwie. W Ustawieniach wybierzesz, co widać najpierw.</span>
                    </div>
                </div>
            </div>

            <button id="help-back-btn" class="action-btn help-back-btn">Wróć do Panelu Głównego</button>
        </div>
    `;

    screen.innerHTML = html;

    screen.querySelector('#help-back-btn').addEventListener('click', () => {
        navigateTo('main');
    });

    navigateTo('help');
};