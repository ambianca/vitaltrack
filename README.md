# VitalTrack - Calculadora de IMC Evolutiva

O **VitalTrack** é um gerenciador e rastreador evolutivo de Índice de Massa Corporal (IMC) projetado com foco em usabilidade, design premium e flexibilidade. Ele permite que múltiplos usuários calculem seu IMC instantaneamente, acompanhem o histórico de medições, analisem tendências de progresso corporal em gráficos interativos e editem ou excluam registros anteriores.

A aplicação conta com um backend robusto em Python (Flask) e persistência de dados dual-mode: integração com o **Google Firebase (Firestore & Authentication)** para produção e um **Fallback Local Automático (SQLite & Mock Auth)** para desenvolvimento offline imediato.

---

## 🎨 Interface e Design (VitalTrack UI)

Inspirado no design do Google Stitch, o VitalTrack foi construído com CSS Vanilla de alta fidelidade:
*   **Tema Claro/Slate**: Cores harmoniosas com destaques em Verde Vitalidade (`#00875a`).
*   **Visualização Instantânea**: Indicador móvel dinâmico posicionado sobre a barra de espectro de IMC (Magreza, Peso Normal, Sobrepeso e Obesidade).
*   **Acompanhamento Inteligente (SPA)**: Navegação rápida por abas inferiores sem recarregamento da página (Tracker, Histórico, Tendências e Perfil).
*   **Gráficos Ricos**: Curva de evolução temporal do peso e do IMC desenhada com **Chart.js** utilizando gradientes de preenchimento.
*   **Health & Clinical Insights**: Recomendações e análises clínicas geradas dinamicamente com base nos dados registrados pelo usuário.

---

## 🛠️ Tecnologias Utilizadas

*   **Backend**: Python 3.x, Flask (Rotas RESTful e Servidor estático), PyJWT (Geração de tokens mock offline), python-dotenv.
*   **Banco de Dados**:
    *   *Nuvem*: Google Cloud Firebase Firestore.
    *   *Local*: SQLite3 (integrado no Python).
*   **Autenticação**:
    *   *Nuvem*: Firebase Authentication (Login Google & Login Tradicional).
    *   *Local*: JWT Mock Simulator ("Entrar como Visitante" ou por formulário offline).
*   **Frontend**: HTML5 Semântico, CSS3 (com Grid, Flexbox e custom properties), JavaScript Moderno (ES6 Fetch API), Chart.js (Gráficos), FontAwesome (Ícones).

---

## 💾 Estrutura do Banco de Dados

### 1. Modelo de Produção (Google Firestore)

*   **Coleção `users`** (Identificado pelo `uid` gerado no Firebase Auth):
    ```json
    {
      "email": "string (ex: usuario@email.com)",
      "display_name": "string (ex: Maria Silva)",
      "photo_url": "string (URL da foto de perfil ou avatar)",
      "height": "number (Altura em cm, ex: 175)",
      "target_weight": "number (Peso meta em kg, ex: 68.0)",
      "created_at": "string (ISO timestamp de criação)"
    }
    ```
*   **Coleção `records`** (ID de documento gerado automaticamente):
    ```json
    {
      "uid": "string (Chave estrangeira vinculando a users.uid)",
      "weight": "number (Peso em kg, ex: 72.5)",
      "height": "number (Altura em cm, ex: 175)",
      "bmi": "number (IMC calculado automaticamente, ex: 23.67)",
      "timestamp": "timestamp (Data/Hora do registro)"
    }
    ```

### 2. Modelo Local Fallback (SQLite - `vitaltrack.db`)

*   **Tabela `users`**:
    *   `id` (TEXT, PRIMARY KEY): ID único do usuário.
    *   `email` (TEXT): E-mail do usuário.
    *   `display_name` (TEXT): Nome de exibição.
    *   `photo_url` (TEXT): Link da foto do avatar.
    *   `created_at` (TEXT): Data de cadastro (ISO).
    *   `height` (REAL): Altura padrão do perfil em cm.
    *   `target_weight` (REAL): Meta de peso em kg.
*   **Tabela `records`**:
    *   `id` (TEXT, PRIMARY KEY): ID do registro de IMC.
    *   `user_id` (TEXT, FOREIGN KEY referenciando `users.id` com cascata): Dono do registro.
    *   `weight` (REAL): Peso em kg.
    *   `height` (REAL): Altura em cm.
    *   `bmi` (REAL): IMC calculado.
    *   `timestamp` (TEXT): ISO timestamp do cálculo.

---

## 🚀 Como Rodar o Projeto Localmente

### 1. Pré-requisitos
Certifique-se de ter o **Python 3.x** instalado em sua máquina.

### 2. Instalação e Preparação do Ambiente

No terminal (PowerShell no Windows ou Bash no Linux/macOS), no diretório raiz do projeto:

```powershell
# 1. Crie o ambiente virtual do Python
python -m venv .venv

# 2. Ative o ambiente virtual
# No Windows (PowerShell):
.venv\Scripts\Activate.ps1
# No Windows (CMD):
.venv\Scripts\activate.bat
# No Linux/macOS:
source .venv/bin/activate

# 3. Instale as dependências necessárias
pip install -r requirements.txt
```

### 3. Configuração das Variáveis de Ambiente

O projeto vem com um arquivo `.env` pré-configurado para rodar no **Modo Local (SQLite / Mock Auth)** de forma instantânea.
Se desejar conectar ao seu próprio **Google Firebase**, siga estes passos:

1.  Abra o arquivo `.env`.
2.  Mude a variável `USE_LOCAL_FALLBACK` para `False`.
3.  Crie um projeto no console do Firebase e configure o **Firestore Database** e o **Firebase Authentication** (ative os provedores de "E-mail/Senha" e "Google").
4.  Crie uma conta de serviço para o seu projeto do Firebase em *Configurações do Projeto > Contas de Serviço*. Gere uma chave privada em formato JSON, salve-a na raiz do projeto com o nome `firebase-key.json` e declare-a na variável `FIREBASE_SERVICE_ACCOUNT_JSON`.
5.  Copie as credenciais da aplicação Web do Firebase e preencha as variáveis de ambiente correspondentes no `.env`:
    ```dotenv
    USE_LOCAL_FALLBACK=False
    FIREBASE_SERVICE_ACCOUNT_JSON=firebase-key.json
    
    FIREBASE_API_KEY=sua_api_key
    FIREBASE_AUTH_DOMAIN=seu-projeto.firebaseapp.com
    FIREBASE_PROJECT_ID=seu-projeto
    FIREBASE_STORAGE_BUCKET=seu-projeto.appspot.com
    FIREBASE_MESSAGING_SENDER_ID=seu_sender_id
    FIREBASE_APP_ID=seu_app_id
    ```

### 4. Inicializando a Aplicação

Com o ambiente virtual ativado, execute o seguinte comando:

```bash
python app.py
```

O servidor será iniciado na porta **5000**. Abra o seu navegador e acesse:
👉 **[http://localhost:5000](http://localhost:5000)**

---

## 🧪 Verificação de Funcionalidades

Para validar o funcionamento imediatamente sem nenhuma configuração prévia de credenciais:
1.  Na tela inicial do VitalTrack, clique em **"Entrar como Visitante"**.
2.  Insira uma altura (ex: `180` cm) e um peso (ex: `80` kg) na aba **Calcular** para ver o cálculo dinâmico do IMC.
3.  Clique em **"Salvar Registro"**. Você será redirecionado para a aba **Histórico**, onde o registro aparecerá em uma lista interativa.
4.  Adicione outros pesos e alturas e mude a aba para **Tendências** para analisar a evolução em formato gráfico.
5.  Na aba **Histórico**, use os botões de **Lápis** para editar a altura/peso de registros anteriores ou a **Lixeira** para removê-los.
6.  Na aba **Perfil**, configure sua altura fixa e peso meta para manter o formulário de cálculo sempre ajustado às suas informações básicas.
