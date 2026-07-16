// Estado Global da Aplicação
let appConfig = {
    useLocalFallback: true,
    firebaseConfig: {}
};

let currentUser = null;
let authToken = null;
let bmiChart = null;
let trendsMode = 'bmi'; // 'bmi' ou 'weight'
let currentAuthTab = 'login'; // 'login' ou 'register'
let allRecords = [];

// Elementos da DOM frequentemente acessados
const screens = {
    auth: document.getElementById('screen-auth'),
    main: document.getElementById('screen-main')
};

// ================= INICIALIZAÇÃO E AJUSTES DE STARTUP =================

document.addEventListener('DOMContentLoaded', async () => {
    // 1. Busca as configurações do Backend
    await fetchConfig();
    
    // 2. Restaura sessão anterior salva no LocalStorage
    restoreSession();
    
    // Se o Firebase estiver ativo, configura o observador de estado
    if (!appConfig.useLocalFallback) {
        initFirebase();
    } else {
        // Modo offline: se já temos token local, carrega os dados
        if (authToken) {
            loadUserData();
        } else {
            showScreen('auth');
        }
    }
});

// Busca as configurações da API
async function fetchConfig() {
    try {
        const response = await fetch('/api/config');
        appConfig = await response.json();
        
        const modeIndicator = document.getElementById('auth-mode-indicator');
        if (appConfig.useLocalFallback) {
            modeIndicator.innerText = "Modo Local (SQLite / Mock Auth)";
            modeIndicator.style.color = "var(--primary)";
        } else {
            modeIndicator.innerText = "Modo Cloud (Firebase Ativo)";
            modeIndicator.style.color = "var(--normal)";
        }
    } catch (e) {
        console.error("Falha ao obter configurações do servidor:", e);
        appConfig.useLocalFallback = true;
    }
}

// Inicializa o Firebase no Frontend
function initFirebase() {
    try {
        firebase.initializeApp(appConfig.firebaseConfig);
        
        // Observador de estado do Firebase Auth
        firebase.auth().onAuthStateChanged(async (fbUser) => {
            if (fbUser) {
                // Usuário logado no Firebase Auth
                const token = await fbUser.getIdToken();
                authToken = token;
                localStorage.setItem('auth_token', token);
                
                // Sincroniza dados com o backend Flask
                const syncResponse = await fetch('/api/auth/firebase-sync', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({
                        email: fbUser.email,
                        name: fbUser.displayName || fbUser.email.split('@')[0],
                        picture: fbUser.photoURL || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=256"
                    })
                });
                
                if (syncResponse.ok) {
                    const data = await syncResponse.json();
                    currentUser = data.user;
                    localStorage.setItem('current_user', JSON.stringify(currentUser));
                    
                    // Exibe a tela principal e carrega os dados
                    showScreen('main');
                    loadUserData();
                } else {
                    console.error("Erro ao sincronizar usuário com o backend");
                    handleLogout();
                }
            } else {
                // Usuário deslogado no Firebase
                currentUser = null;
                authToken = null;
                localStorage.removeItem('auth_token');
                localStorage.removeItem('current_user');
                showScreen('auth');
            }
        });
    } catch (e) {
        console.error("Erro ao configurar Firebase Web SDK:", e);
    }
}

// Restaura a sessão caso exista no localStorage
function restoreSession() {
    authToken = localStorage.getItem('auth_token');
    const userStr = localStorage.getItem('current_user');
    if (userStr) {
        try {
            currentUser = JSON.parse(userStr);
        } catch (e) {
            currentUser = null;
        }
    }
}

// Alterna a exibição das telas principais
function showScreen(screenId) {
    if (screenId === 'auth') {
        screens.auth.style.display = 'flex';
        screens.main.style.display = 'none';
    } else {
        screens.auth.style.display = 'none';
        screens.main.style.display = 'flex';
    }
}

// ================= FLUXO DE AUTENTICAÇÃO =================

// Alterna entre abas de Login e Cadastro de E-mail
function toggleAuthTab(tab) {
    currentAuthTab = tab;
    const btnLogin = document.getElementById('btn-tab-login');
    const btnRegister = document.getElementById('btn-tab-register');
    const nameGroup = document.getElementById('group-register-name');
    const submitBtn = document.getElementById('btn-submit-auth');
    
    if (tab === 'login') {
        btnLogin.classList.add('active');
        btnRegister.classList.remove('active');
        nameGroup.style.display = 'none';
        submitBtn.innerText = "Entrar";
    } else {
        btnLogin.classList.remove('active');
        btnRegister.classList.add('active');
        nameGroup.style.display = 'block';
        submitBtn.innerText = "Cadastrar Conta";
    }
}

// Autenticação tradicional por E-mail e Senha
async function handleEmailAuth(event) {
    event.preventDefault();
    const email = document.getElementById('auth-email').value;
    const password = document.getElementById('auth-password').value;
    const name = document.getElementById('auth-name').value;
    
    if (appConfig.useLocalFallback) {
        // Simulação Offline de Login/Registro
        const response = await fetch('/api/auth/mock-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, name: name || email.split('@')[0], password })
        });
        
        if (response.ok) {
            const data = await response.json();
            authToken = data.token;
            currentUser = data.user;
            localStorage.setItem('auth_token', authToken);
            localStorage.setItem('current_user', JSON.stringify(currentUser));
            showScreen('main');
            loadUserData();
        } else {
            const err = await response.json();
            alert("Erro no Login Local: " + err.error);
        }
    } else {
        // Autenticação usando Firebase Auth real
        try {
            if (currentAuthTab === 'login') {
                await firebase.auth().signInWithEmailAndPassword(email, password);
            } else {
                if (password.length < 6) {
                    alert("A senha deve conter pelo menos 6 caracteres.");
                    return;
                }
                const credentials = await firebase.auth().createUserWithEmailAndPassword(email, password);
                if (credentials.user) {
                    await credentials.user.updateProfile({
                        displayName: name || email.split('@')[0]
                    });
                }
            }
        } catch (error) {
            console.error("Erro Firebase Auth:", error);
            alert("Erro na Autenticação: " + getFirebaseErrorMessage(error.code));
        }
    }
}

// Login com Google
async function handleGoogleLogin() {
    if (appConfig.useLocalFallback) {
        // Simula login de visitante com dados do Google Mock
        const response = await fetch('/api/auth/mock-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: 'maria.silva@gmail.com',
                name: 'Maria Silva',
                picture: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=256'
            })
        });
        
        if (response.ok) {
            const data = await response.json();
            authToken = data.token;
            currentUser = data.user;
            localStorage.setItem('auth_token', authToken);
            localStorage.setItem('current_user', JSON.stringify(currentUser));
            showScreen('main');
            loadUserData();
        }
    } else {
        // Google Login real usando o Firebase Provider
        try {
            const provider = new firebase.auth.GoogleAuthProvider();
            await firebase.auth().signInWithPopup(provider);
        } catch (error) {
            console.error("Erro no login com Google (Firebase):", error);
            alert("Falha no login com Google: " + error.message);
        }
    }
}

// Login de visitante anônimo (Guest)
async function handleGuestLogin() {
    try {
        const response = await fetch('/api/auth/mock-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: 'visitante@vitaltrack.com',
                name: 'Visitante (Guest)',
                picture: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=256'
            })
        });
        
        if (response.ok) {
            const data = await response.json();
            authToken = data.token;
            currentUser = data.user;
            localStorage.setItem('auth_token', authToken);
            localStorage.setItem('current_user', JSON.stringify(currentUser));
            showScreen('main');
            loadUserData();
        }
    } catch (e) {
        console.error("Erro ao entrar como visitante:", e);
        alert("Erro ao conectar no servidor.");
    }
}

// Realiza Logout do Usuário
async function handleLogout() {
    if (!appConfig.useLocalFallback) {
        try {
            await firebase.auth().signOut();
        } catch (e) {
            console.error("Erro ao fazer logout do Firebase:", e);
        }
    }
    
    // Limpa estado local
    authToken = null;
    currentUser = null;
    allRecords = [];
    localStorage.removeItem('auth_token');
    localStorage.removeItem('current_user');
    
    // Limpa inputs e gráfico
    document.getElementById('calc-height').value = '';
    document.getElementById('calc-weight').value = '';
    document.getElementById('instant-bmi').innerText = '--.-';
    document.getElementById('instant-category').innerText = 'Digite seus dados';
    document.getElementById('spectrum-indicator').style.left = '50%';
    
    if (bmiChart) {
        bmiChart.destroy();
        bmiChart = null;
    }
    
    showScreen('auth');
}

// Auxiliar: Traduz códigos de erro do Firebase Auth para português
function getFirebaseErrorMessage(code) {
    switch (code) {
        case 'auth/invalid-email': return 'O endereço de e-mail é inválido.';
        case 'auth/user-disabled': return 'Esta conta foi desativada.';
        case 'auth/user-not-found': return 'Não encontramos nenhum usuário com este e-mail.';
        case 'auth/wrong-password': return 'A senha informada está incorreta.';
        case 'auth/email-already-in-use': return 'Este e-mail já está sendo utilizado por outra conta.';
        case 'auth/weak-password': return 'A senha deve conter no mínimo 6 caracteres.';
        default: return 'Ocorreu um erro desconhecido na autenticação.';
    }
}

// ================= GERENCIAMENTO DE ABAS SPA =================

function switchTab(tabId) {
    // 1. Remove ativa de todas as abas e botões
    document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
    
    // 2. Adiciona ativo ao correspondente
    document.getElementById(`tab-${tabId}`).classList.add('active');
    document.getElementById(`nav-${tabId}`).classList.add('active');
    
    // 3. Atualiza dados específicos da aba
    if (tabId === 'history') {
        fetchRecordsAndRender();
    } else if (tabId === 'trends') {
        fetchRecordsAndRenderTrends();
    } else if (tabId === 'profile') {
        loadUserProfile();
    }
}

// ================= REQUISIÇÕES E CARREGAMENTO DE DADOS =================

// Carrega os dados iniciais ao logar
async function loadUserData() {
    try {
        const response = await fetch('/api/profile', {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        
        if (response.ok) {
            currentUser = await response.json();
            localStorage.setItem('current_user', JSON.stringify(currentUser));
            
            // Exibe informações básicas do usuário no cabeçalho
            document.getElementById('user-display-name').innerText = currentUser.display_name || "Usuário";
            document.getElementById('user-email-desc').innerText = currentUser.email;
            document.getElementById('user-photo').src = currentUser.photo_url || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=256";
            
            // Se o usuário tiver altura padrão configurada, pré-preenche o formulário do Tracker
            if (currentUser.height) {
                document.getElementById('calc-height').value = Math.round(currentUser.height);
            }
            
            // Vai para a aba inicial de cálculo
            switchTab('tracker');
        } else {
            // Se der erro de token inválido, desloga
            handleLogout();
        }
    } catch (e) {
        console.error("Falha ao carregar perfil do usuário:", e);
    }
}

// ================= ABA TRACKER (CÁLCULO E PERSISTÊNCIA) =================

// Calcula IMC em tempo real conforme digitação
function calculateInstantBMI() {
    const heightInput = document.getElementById('calc-height').value;
    const weightInput = document.getElementById('calc-weight').value;
    
    const height = parseFloat(heightInput);
    const weight = parseFloat(weightInput);
    
    const resultVal = document.getElementById('instant-bmi');
    const resultLbl = document.getElementById('instant-category');
    const indicator = document.getElementById('spectrum-indicator');
    const insightTitle = document.getElementById('insight-title');
    const insightDesc = document.getElementById('insight-desc');
    
    if (isNaN(height) || isNaN(weight) || height <= 0 || weight <= 0) {
        resultVal.innerText = '--.-';
        resultLbl.innerText = 'Digite seus dados';
        resultLbl.style.backgroundColor = 'var(--text-light)';
        indicator.style.left = '50%';
        insightTitle.innerText = "Health Insight";
        insightDesc.innerText = "O Índice de Massa Corporal (IMC) é uma estimativa de gordura corporal usada para classificar o peso de adultos.";
        return;
    }
    
    // Calcula o IMC
    const heightMeters = height / 100.0;
    const bmi = weight / (heightMeters * heightMeters);
    const bmiFixed = bmi.toFixed(1);
    
    resultVal.innerText = bmiFixed;
    
    // Determina Categoria, Cor e Posição do Indicador no Espectro
    let category = '';
    let categoryColor = '';
    let pctPosition = 50; // Posição de 0 a 100 na barra
    let insightMsg = '';
    
    if (bmi < 18.5) {
        category = 'Abaixo do Peso';
        categoryColor = 'var(--underweight)';
        insightMsg = 'Abaixo do peso ideal. É importante buscar orientação nutricional para garantir o consumo adequado de nutrientes e calorias.';
        // Mapeia 10-18.5 para 5% - 20%
        pctPosition = 5 + ((bmi - 10) / (18.5 - 10)) * 15;
    } else if (bmi >= 18.5 && bmi < 25.0) {
        category = 'Peso Normal';
        categoryColor = 'var(--normal)';
        insightMsg = 'Excelente! Seu peso está na faixa saudável recomendada pela OMS. Continue mantendo bons hábitos alimentares e de atividade física!';
        // Mapeia 18.5-25 para 20% - 50%
        pctPosition = 20 + ((bmi - 18.5) / (25.0 - 18.5)) * 30;
    } else if (bmi >= 25.0 && bmi < 30.0) {
        category = 'Sobrepeso';
        categoryColor = 'var(--overweight)';
        insightMsg = 'Seu peso está ligeiramente acima da faixa considerada normal. Pequenas mudanças de hábitos na alimentação e exercícios já farão grande diferença.';
        // Mapeia 25-30 para 50% - 75%
        pctPosition = 50 + ((bmi - 25.0) / (30.0 - 25.0)) * 25;
    } else {
        category = 'Obesidade';
        categoryColor = 'var(--obese)';
        insightMsg = 'Indica gordura corporal excessiva. Recomendamos uma consulta com nutricionista ou endocrinologista para um planejamento de saúde seguro e direcionado.';
        // Mapeia 30-40 para 75% - 95%
        pctPosition = 75 + ((bmi - 30.0) / (40.0 - 30.0)) * 20;
    }
    
    // Limita porcentagem entre 2% e 98% para não sair da barra
    pctPosition = Math.max(2, Math.min(98, pctPosition));
    
    // Atualiza a UI
    resultLbl.innerText = category;
    resultLbl.style.backgroundColor = categoryColor;
    indicator.style.left = `${pctPosition}%`;
    indicator.style.borderColor = categoryColor;
    
    insightTitle.innerText = `Recomendação: ${category}`;
    insightDesc.innerText = insightMsg;
}

// Salva o cálculo no Banco de Dados
async function saveRecord() {
    const height = parseFloat(document.getElementById('calc-height').value);
    const weight = parseFloat(document.getElementById('calc-weight').value);
    
    if (isNaN(height) || isNaN(weight) || height <= 0 || weight <= 0) {
        alert("Por favor, insira valores válidos para peso e altura antes de salvar.");
        return;
    }
    
    try {
        const response = await fetch('/api/records', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${authToken}`
            },
            body: JSON.stringify({ height, weight })
        });
        
        if (response.ok) {
            // Limpa o peso após salvar, mantém a altura
            document.getElementById('calc-weight').value = '';
            calculateInstantBMI();
            
            // Notifica sucesso e muda para o Histórico
            switchTab('history');
        } else {
            const err = await response.json();
            alert("Erro ao salvar: " + err.error);
        }
    } catch (e) {
        console.error("Falha ao salvar registro:", e);
        alert("Erro de conexão ao salvar registro.");
    }
}

// ================= ABA HISTÓRICO (CRUD) =================

// Busca os registros e renderiza a lista na tela de histórico
async function fetchRecordsAndRender() {
    try {
        const response = await fetch('/api/records', {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        
        if (response.ok) {
            allRecords = await response.json();
            renderHistoryList();
        } else {
            console.error("Erro ao buscar histórico");
        }
    } catch (e) {
        console.error("Erro na requisição do histórico:", e);
    }
}

// Renderiza a lista filtrada no container
function renderHistoryList() {
    const listContainer = document.getElementById('history-list');
    const searchQuery = document.getElementById('history-search').value.toLowerCase().trim();
    
    listContainer.innerHTML = '';
    
    // Filtra registros baseado na busca
    const filteredRecords = allRecords.filter(rec => {
        if (!searchQuery) return true;
        
        const dateStr = formatDate(rec.timestamp).toLowerCase();
        const weightStr = `${rec.weight}kg`;
        const bmiStr = rec.bmi.toString();
        const catStr = getBMICategory(rec.bmi).toLowerCase();
        
        return dateStr.includes(searchQuery) || 
               weightStr.includes(searchQuery) || 
               bmiStr.includes(searchQuery) ||
               catStr.includes(searchQuery);
    });
    
    if (filteredRecords.length === 0) {
        listContainer.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa-solid fa-folder-open"></i></div>
                <p>Nenhum registro encontrado.</p>
                <p style="font-size: 11px; margin-top: 4px;">Insira peso e altura na aba principal para registrar.</p>
            </div>
        `;
        return;
    }
    
    // Cria os cards dinamicamente
    filteredRecords.forEach(rec => {
        const category = getBMICategory(rec.bmi);
        const categoryColorClass = getBMICategoryColor(rec.bmi);
        const formattedDate = formatDate(rec.timestamp);
        
        const card = document.createElement('div');
        card.className = 'history-card';
        card.innerHTML = `
            <div class="history-card-left">
                <div class="history-date"><i class="fa-regular fa-calendar-days"></i> ${formattedDate}</div>
                <div class="history-specs">${rec.weight} <span>kg</span> &nbsp;•&nbsp; ${rec.height} <span>cm</span></div>
            </div>
            
            <div class="history-card-right">
                <div class="history-bmi-badge">
                    <div class="history-bmi-num">${rec.bmi.toFixed(1)}</div>
                    <span class="history-bmi-cat" style="background-color: ${categoryColorClass};">${category}</span>
                </div>
                
                <div class="history-actions">
                    <button class="action-btn" title="Editar" onclick="openEditModal('${rec.id}', ${rec.weight}, ${rec.height})">
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <button class="action-btn btn-delete" title="Deletar" onclick="handleDeleteRecord('${rec.id}')">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </div>
        `;
        listContainer.appendChild(card);
    });
}

// Deleta registro após confirmação
async function handleDeleteRecord(id) {
    if (!confirm("Tem certeza que deseja excluir permanentemente este registro de IMC?")) {
        return;
    }
    
    try {
        const response = await fetch(`/api/records/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        
        if (response.ok) {
            allRecords = allRecords.filter(r => r.id !== id);
            renderHistoryList();
        } else {
            alert("Erro ao excluir o registro.");
        }
    } catch (e) {
        console.error("Falha ao excluir registro:", e);
    }
}

// Abre modal de Edição
function openEditModal(id, weight, height) {
    document.getElementById('edit-record-id').value = id;
    document.getElementById('edit-weight').value = weight;
    document.getElementById('edit-height').value = height;
    document.getElementById('modal-edit-record').classList.add('active');
}

// Fecha modal de Edição
function closeEditModal() {
    document.getElementById('modal-edit-record').classList.remove('active');
}

// Envia alterações de edição do registro
async function saveEditedRecord(event) {
    event.preventDefault();
    const id = document.getElementById('edit-record-id').value;
    const weight = parseFloat(document.getElementById('edit-weight').value);
    const height = parseFloat(document.getElementById('edit-height').value);
    
    if (isNaN(weight) || isNaN(height) || weight <= 0 || height <= 0) {
        alert("Por favor, insira valores numéricos válidos.");
        return;
    }
    
    try {
        const response = await fetch(`/api/records/${id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${authToken}`
            },
            body: JSON.stringify({ weight, height })
        });
        
        if (response.ok) {
            closeEditModal();
            fetchRecordsAndRender();
        } else {
            alert("Não foi possível editar o registro.");
        }
    } catch (e) {
        console.error("Erro ao salvar edição:", e);
    }
}

// ================= ABA TENDÊNCIAS (GRÁFICOS E METAS) =================

// Busca e carrega os registros para atualizar gráficos e estatísticas
async function fetchRecordsAndRenderTrends() {
    try {
        const response = await fetch('/api/records', {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        
        if (response.ok) {
            allRecords = await response.json();
            renderTrendsChart();
            renderStatsDashboard();
        }
    } catch (e) {
        console.error("Erro ao atualizar aba de tendências:", e);
    }
}

// Alterna o gráfico entre modo IMC ou Peso
function toggleTrendsMode(mode) {
    trendsmode = mode; // Ajusta case-insensitivity caso clique rápido
    trendsmode = mode;
    trendsmode = mode;
    trendsmode = mode;
    trendsmode = mode; // Para garantir a atribuição local na var global
    trendsmode = mode;
    // O JS usa a variável global "trendsMode"
    trendsMode = mode;
    
    document.getElementById('btn-trends-bmi').classList.toggle('active', mode === 'bmi');
    document.getElementById('btn-trends-weight').classList.toggle('active', mode === 'weight');
    
    renderTrendsChart();
}

// Renderiza o gráfico usando o Chart.js
function renderTrendsChart() {
    const ctx = document.getElementById('trendsChart').getContext('2d');
    
    if (bmiChart) {
        bmiChart.destroy();
    }
    
    if (allRecords.length === 0) {
        // Exibe um gráfico limpo vazio caso não haja registros
        bmiChart = new Chart(ctx, {
            type: 'line',
            data: { labels: ['Sem dados'], datasets: [] },
            options: { responsive: true, maintainAspectRatio: false }
        });
        return;
    }
    
    // Ordena registros cronologicamente (do mais antigo para o mais recente)
    const sortedRecords = [...allRecords].reverse();
    
    const labels = sortedRecords.map(r => formatDateShort(r.timestamp));
    const datasetData = sortedRecords.map(r => trendsMode === 'bmi' ? r.bmi : r.weight);
    const labelTitle = trendsMode === 'bmi' ? 'Índice de IMC' : 'Peso (kg)';
    
    // Cria um gradiente sob a linha
    const gradient = ctx.createLinearGradient(0, 0, 0, 200);
    gradient.addColorStop(0, 'rgba(0, 135, 90, 0.3)');
    gradient.addColorStop(1, 'rgba(0, 135, 90, 0.0)');
    
    bmiChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: labelTitle,
                data: datasetData,
                borderColor: '#00875a',
                borderWidth: 3,
                backgroundColor: gradient,
                fill: true,
                tension: 0.3,
                pointBackgroundColor: '#00875a',
                pointBorderColor: '#ffffff',
                pointBorderWidth: 2,
                pointRadius: 5,
                pointHoverRadius: 7
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { font: { size: 10, weight: '600' }, color: 'var(--text-secondary)' }
                },
                y: {
                    grid: { color: 'rgba(226, 232, 240, 0.6)' },
                    ticks: { font: { size: 10, weight: '600' }, color: 'var(--text-secondary)' }
                }
            }
        }
    });
}

// Renderiza as estatísticas do painel de tendências
function renderStatsDashboard() {
    const bmis = allRecords.map(r => r.bmi);
    const weights = allRecords.map(r => r.weight);
    
    const statsMaxBmi = document.getElementById('stats-max-bmi');
    const statsMaxBmiDate = document.getElementById('stats-max-bmi-date');
    const statsMinBmi = document.getElementById('stats-min-bmi');
    const statsMinBmiDate = document.getElementById('stats-min-bmi-date');
    
    const statsStartWeight = document.getElementById('stats-start-weight');
    const statsStartWeightDate = document.getElementById('stats-start-weight-date');
    const statsCurrentWeight = document.getElementById('stats-current-weight');
    const statsCurrentWeightDate = document.getElementById('stats-current-weight-date');
    const clinicalDesc = document.getElementById('clinical-insight-desc');
    
    if (allRecords.length === 0) {
        statsMaxBmi.innerText = '--.-';
        statsMinBmi.innerText = '--.-';
        statsStartWeight.innerHTML = '--.- <span style="font-size: 11px;">kg</span>';
        statsCurrentWeight.innerHTML = '--.- <span style="font-size: 11px;">kg</span>';
        clinicalDesc.innerText = "Cadastre registros de datas diferentes para visualizar sua evolução gráfica. Manter a regularidade ajuda a identificar padrões!";
        return;
    }
    
    // Busca valores máximos e mínimos de IMC
    const maxBmi = Math.max(...bmis);
    const minBmi = Math.min(...bmis);
    const maxBmiRecord = allRecords.find(r => r.bmi === maxBmi);
    const minBmiRecord = allRecords.find(r => r.bmi === minBmi);
    
    statsMaxBmi.innerText = maxBmi.toFixed(1);
    statsMaxBmiDate.innerText = formatDateShort(maxBmiRecord.timestamp);
    
    statsMinBmi.innerText = minBmi.toFixed(1);
    statsMinBmiDate.innerText = formatDateShort(minBmiRecord.timestamp);
    
    // Registro inicial (mais antigo - último elemento do array) e atual (mais recente - primeiro elemento do array)
    const oldestRecord = allRecords[allRecords.length - 1];
    const latestRecord = allRecords[0];
    
    statsStartWeight.innerHTML = `${oldestRecord.weight.toFixed(1)} <span style="font-size: 11px;">kg</span>`;
    statsStartWeightDate.innerText = formatDateShort(oldestRecord.timestamp);
    
    statsCurrentWeight.innerHTML = `${latestRecord.weight.toFixed(1)} <span style="font-size: 11px;">kg</span>`;
    statsCurrentWeightDate.innerText = formatDateShort(latestRecord.timestamp);
    
    // Gera a mensagem de Insight Clínico Baseado em Dados Reais
    if (allRecords.length >= 2) {
        const weightDiff = latestRecord.weight - oldestRecord.weight;
        const diffAbs = Math.abs(weightDiff).toFixed(1);
        
        if (weightDiff < 0) {
            clinicalDesc.innerText = `Seu peso diminuiu ${diffAbs} kg desde o primeiro registro. Isso mostra consistência no seu processo de redução corporal. Continue assim!`;
        } else if (weightDiff > 0) {
            clinicalDesc.innerText = `Seu peso aumentou ${diffAbs} kg desde o primeiro registro. Caso esse ganho seja intencional (hipertrofia/massa muscular), continue focado no seu treino.`;
        } else {
            clinicalDesc.innerText = "Seu peso manteve-se perfeitamente estável em relação ao seu primeiro registro corporal. Uma excelente conquista para manutenção!";
        }
    } else {
        clinicalDesc.innerText = "Cadastre um segundo registro corporal em um dia diferente para iniciar sua análise comparativa de peso automática.";
    }
}

// ================= ABA PERFIL (CONFIGURAÇÃO) =================

// Carrega as informações na aba perfil
async function loadUserProfile() {
    // Exibe dados básicos
    document.getElementById('profile-display-name').innerText = currentUser.display_name || "Usuário";
    document.getElementById('profile-email-desc').innerText = currentUser.email;
    document.getElementById('profile-photo-large').src = currentUser.photo_url || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=256";
    
    // Exibe métricas de configuração (altura e meta de peso)
    const heightVal = document.getElementById('profile-height-val');
    const targetVal = document.getElementById('profile-target-val');
    
    if (currentUser.height) {
        heightVal.innerText = `${Math.round(currentUser.height)} cm`;
    } else {
        heightVal.innerText = '--- cm';
    }
    
    if (currentUser.target_weight) {
        targetVal.innerText = `${currentUser.target_weight.toFixed(1)} kg`;
    } else {
        targetVal.innerText = '--- kg';
    }
}

// Abre o modal de configuração de perfil
function openProfileModal() {
    if (currentUser.height) {
        document.getElementById('settings-height').value = Math.round(currentUser.height);
    } else {
        document.getElementById('settings-height').value = '';
    }
    
    if (currentUser.target_weight) {
        document.getElementById('settings-target-weight').value = currentUser.target_weight;
    } else {
        document.getElementById('settings-target-weight').value = '';
    }
    
    document.getElementById('modal-profile').classList.add('active');
}

// Fecha o modal de configuração de perfil
function closeProfileModal() {
    document.getElementById('modal-profile').classList.remove('active');
}

// Envia configurações do perfil ao backend
async function saveProfileSettings(event) {
    event.preventDefault();
    const height = parseFloat(document.getElementById('settings-height').value);
    const target_weight = parseFloat(document.getElementById('settings-target-weight').value);
    
    if (isNaN(height) || isNaN(target_weight) || height <= 0 || target_weight <= 0) {
        alert("Por favor, insira valores válidos.");
        return;
    }
    
    try {
        const response = await fetch('/api/profile', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${authToken}`
            },
            body: JSON.stringify({ height, target_weight })
        });
        
        if (response.ok) {
            const data = await response.json();
            currentUser = data.user;
            localStorage.setItem('current_user', JSON.stringify(currentUser));
            
            // Atualiza o input padrão do tracker também
            document.getElementById('calc-height').value = Math.round(currentUser.height);
            calculateInstantBMI();
            
            closeProfileModal();
            loadUserProfile();
        } else {
            alert("Falha ao salvar configurações do perfil.");
        }
    } catch (e) {
        console.error("Falha ao conectar no servidor para salvar configurações:", e);
    }
}

// ================= UTILITÁRIOS E AUXILIARES DE FORMATAÇÃO =================

// Retorna o texto da faixa de peso conforme valor de IMC
function getBMICategory(bmi) {
    if (bmi < 18.5) return 'Abaixo do Peso';
    if (bmi >= 18.5 && bmi < 25.0) return 'Peso Normal';
    if (bmi >= 25.0 && bmi < 30.0) return 'Sobrepeso';
    return 'Obesidade';
}

// Retorna a cor correspondente a faixa de peso
function getBMICategoryColor(bmi) {
    if (bmi < 18.5) return 'var(--underweight)';
    if (bmi >= 18.5 && bmi < 25.0) return 'var(--normal)';
    if (bmi >= 25.0 && bmi < 30.0) return 'var(--overweight)';
    return 'var(--obese)';
}

// Formata data ISO (ex: "2026-07-15T15:20:00") para "15 Jul 2026, 15:20"
function formatDate(isoString) {
    if (!isoString) return '';
    try {
        const date = new Date(isoString);
        
        const options = { 
            day: '2-digit', 
            month: 'short', 
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        };
        return date.toLocaleDateString('pt-BR', options).replace('.', '');
    } catch (e) {
        return isoString;
    }
}

// Formata data ISO para rótulo curto no gráfico (ex: "15/07" ou "15 Jul")
function formatDateShort(isoString) {
    if (!isoString) return '';
    try {
        const date = new Date(isoString);
        const options = { day: '2-digit', month: 'short' };
        return date.toLocaleDateString('pt-BR', options).replace('.', '');
    } catch (e) {
        return isoString;
    }
}
