import os
import sys
from functools import wraps
from datetime import datetime, timedelta
from flask import Flask, request, jsonify, g, send_from_directory
from dotenv import load_dotenv
import jwt

# Carrega as variáveis de ambiente do .env
load_dotenv()

app = Flask(__name__, static_folder="static", static_url_path="")

# Configurações do App
PORT = int(os.getenv("PORT", 5000))
USE_LOCAL_FALLBACK = os.getenv("USE_LOCAL_FALLBACK", "True").lower() in ("true", "1", "yes")
JWT_SECRET = os.getenv("JWT_SECRET", "desenvolvimento_local_vitaltrack_2026")

# Inicialização do Banco de Dados
db = None
firebase_web_config = {}

if not USE_LOCAL_FALLBACK:
    try:
        import firebase_admin
        from firebase_admin import credentials, auth
        
        # Carrega credenciais do Firebase Admin
        firebase_json_content = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON_CONTENT")
        if firebase_json_content:
            import json
            cred = credentials.Certificate(json.loads(firebase_json_content))
            firebase_admin.initialize_app(cred)
            print("[INFO] Firebase Admin SDK inicializado usando conteúdo JSON da variável de ambiente.")
        else:
            cred_path = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "firebase-key.json")
            if os.path.exists(cred_path):
                cred = credentials.Certificate(cred_path)
                firebase_admin.initialize_app(cred)
                print(f"[INFO] Firebase Admin SDK inicializado usando credenciais de: {cred_path}")
            else:
                # Tenta inicialização padrão (caso esteja rodando no Google Cloud)
                firebase_admin.initialize_app()
                print("[INFO] Firebase Admin SDK inicializado por Application Default Credentials.")
            
        from db_manager import FirestoreDB
        db = FirestoreDB()
        
        # Prepara a configuração do Firebase para o Frontend (chaves públicas de API)
        firebase_web_config = {
            "apiKey": os.getenv("FIREBASE_API_KEY"),
            "authDomain": os.getenv("FIREBASE_AUTH_DOMAIN"),
            "projectId": os.getenv("FIREBASE_PROJECT_ID"),
            "storageBucket": os.getenv("FIREBASE_STORAGE_BUCKET"),
            "messagingSenderId": os.getenv("FIREBASE_MESSAGING_SENDER_ID"),
            "appId": os.getenv("FIREBASE_APP_ID")
        }
        
        # Validação simples: se não houver projectId nas chaves do front, avisa
        if not firebase_web_config["projectId"]:
            print("[ATENÇÃO] Chaves de configuração do Firebase Web estão incompletas no arquivo .env!")
            
    except Exception as e:
        print(f"[ERRO] Falha ao inicializar o Firebase. Ativando SQLite de fallback local. Detalhes: {e}")
        USE_LOCAL_FALLBACK = True

# Fallback se local estiver ativado (ou se o Firebase falhar na inicialização)
if USE_LOCAL_FALLBACK or db is None:
    from db_manager import SQLiteDB
    db = SQLiteDB()
    print("[INFO] Usando banco de dados local SQLite (vitaltrack.db).")


# Decorator para exigir autenticação nas rotas
def require_auth(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        token = None
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.split(" ")[1]
        
        if not token:
            return jsonify({"error": "Token de autenticação ausente"}), 401
            
        try:
            if USE_LOCAL_FALLBACK:
                # Valida o token local mock
                payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
                g.user_id = payload.get("sub")
                g.user_email = payload.get("email")
            else:
                # Valida o token do Firebase Auth
                from firebase_admin import auth
                decoded_token = auth.verify_id_token(token)
                g.user_id = decoded_token.get("uid")
                g.user_email = decoded_token.get("email")
        except Exception as e:
            return jsonify({"error": "Token inválido ou expirado", "details": str(e)}), 401
            
        return f(*args, **kwargs)
    return decorated


# Rota raiz - Serve a SPA
@app.route("/")
def serve_index():
    return send_from_directory("static", "index.html")


# API: Configuração para o frontend saber o modo e pegar as chaves do Firebase
@app.route("/api/config", methods=["GET"])
def get_config():
    return jsonify({
        "useLocalFallback": USE_LOCAL_FALLBACK,
        "firebaseConfig": firebase_web_config
    })


# API: Login simulado no modo local (gera JWT local)
@app.route("/api/auth/mock-login", methods=["POST"])
def mock_login():
    if not USE_LOCAL_FALLBACK:
        return jsonify({"error": "Esta rota é habilitada apenas no modo local/fallback."}), 400
        
    data = request.json or {}
    email = data.get("email", "visitante@vitaltrack.com")
    name = data.get("name", "Visitante")
    picture = data.get("picture", "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=256")
    
    # Define um ID de usuário fixo se for o visitante padrão, ou baseado no email
    if email == "visitante@vitaltrack.com":
        user_id = "user_guest_visitor"
    else:
        user_id = f"user_{email.replace('@', '_').replace('.', '_')}"
        
    # Garante que o usuário existe no SQLite
    db.create_or_update_user(user_id, email, name, picture)
    
    # Gera um JWT válido por 7 dias
    payload = {
        "sub": user_id,
        "email": email,
        "name": name,
        "exp": datetime.utcnow() + timedelta(days=7)
    }
    token = jwt.encode(payload, JWT_SECRET, algorithm="HS256")
    
    return jsonify({
        "token": token,
        "user": {
            "id": user_id,
            "email": email,
            "displayName": name,
            "photoURL": picture
        }
    })


# API: Sincroniza usuário do Firebase no banco de dados local ou Firestore
@app.route("/api/auth/firebase-sync", methods=["POST"])
@require_auth
def firebase_sync():
    data = request.json or {}
    email = data.get("email")
    name = data.get("name")
    picture = data.get("picture")
    
    user = db.create_or_update_user(g.user_id, email, name, picture)
    return jsonify({"success": True, "user": user})


# API: Obter o perfil do usuário logado (altura e meta de peso)
@app.route("/api/profile", methods=["GET"])
@require_auth
def get_profile():
    user = db.get_user(g.user_id)
    if not user:
        return jsonify({"error": "Usuário não encontrado"}), 404
    return jsonify(user)


# API: Atualizar perfil (altura e peso ideal/meta)
@app.route("/api/profile", methods=["PUT"])
@require_auth
def update_profile():
    data = request.json or {}
    try:
        height = float(data.get("height")) if data.get("height") is not None else None
        target_weight = float(data.get("target_weight")) if data.get("target_weight") is not None else None
    except ValueError:
        return jsonify({"error": "Altura e meta de peso devem ser números válidos."}), 400
        
    user = db.update_profile(g.user_id, height, target_weight)
    return jsonify({"success": True, "user": user})


# API: Obter histórico de registros
@app.route("/api/records", methods=["GET"])
@require_auth
def get_records():
    records = db.get_records(g.user_id)
    return jsonify(records)


# API: Criar novo registro de IMC
@app.route("/api/records", methods=["POST"])
@require_auth
def create_record():
    data = request.json or {}
    weight = data.get("weight")
    height = data.get("height")
    timestamp = data.get("timestamp") # Opcional (para poder adicionar retroativo se o usuário quiser)
    
    try:
        weight = float(weight)
        height = float(height)
    except (TypeError, ValueError):
        return jsonify({"error": "Peso e altura inválidos. Devem ser números."}), 400
        
    if weight <= 0 or height <= 0:
        return jsonify({"error": "Peso e altura devem ser maiores que zero."}), 400
        
    # Calcula o IMC: peso (kg) / (altura (m) ^ 2)
    height_meters = height / 100.0
    bmi = round(weight / (height_meters ** 2), 2)
    
    record = db.create_record(g.user_id, weight, height, bmi, timestamp)
    return jsonify(record), 201


# API: Atualizar registro de IMC
@app.route("/api/records/<record_id>", methods=["PUT"])
@require_auth
def update_record(record_id):
    data = request.json or {}
    weight = data.get("weight")
    height = data.get("height")
    
    try:
        weight = float(weight)
        height = float(height)
    except (TypeError, ValueError):
        return jsonify({"error": "Peso e altura inválidos. Devem ser números."}), 400
        
    if weight <= 0 or height <= 0:
        return jsonify({"error": "Peso e altura devem ser maiores que zero."}), 400
        
    height_meters = height / 100.0
    bmi = round(weight / (height_meters ** 2), 2)
    
    success = db.update_record(g.user_id, record_id, weight, height, bmi)
    
    if success:
        return jsonify({"success": True, "bmi": bmi})
    return jsonify({"error": "Falha ao atualizar o registro ou acesso negado."}), 404


# API: Deletar registro de IMC
@app.route("/api/records/<record_id>", methods=["DELETE"])
@require_auth
def delete_record(record_id):
    success = db.delete_record(g.user_id, record_id)
    if success:
        return jsonify({"success": True})
    return jsonify({"error": "Falha ao deletar o registro ou acesso negado."}), 404


if __name__ == "__main__":
    print(f"Iniciando VitalTrack na porta {PORT}...")
    app.run(host="0.0.0.0", port=PORT, debug=True)
