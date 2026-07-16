import os
import sqlite3
import uuid
from datetime import datetime

# Tenta importar as dependências do Firebase. Se falhar, só levantará erro ao tentar usar a classe FirestoreDB.
try:
    import firebase_admin
    from firebase_admin import firestore
except ImportError:
    firebase_admin = None
    firestore = None


class DatabaseInterface:
    """Interface padrão para gerenciar a persistência de dados (Firestore ou SQLite)."""
    
    def get_user(self, user_id):
        raise NotImplementedError

    def create_or_update_user(self, user_id, email, display_name, photo_url):
        raise NotImplementedError

    def update_profile(self, user_id, height, target_weight):
        raise NotImplementedError

    def get_records(self, user_id):
        raise NotImplementedError

    def create_record(self, user_id, weight, height, bmi, timestamp=None):
        raise NotImplementedError

    def update_record(self, user_id, record_id, weight, height, bmi):
        raise NotImplementedError

    def delete_record(self, user_id, record_id):
        raise NotImplementedError


class SQLiteDB(DatabaseInterface):
    """Implementação local com SQLite (Fallback offline)."""
    
    def __init__(self, db_path="vitaltrack.db"):
        self.db_path = db_path
        self._init_db()

    def _get_connection(self):
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self):
        with self._get_connection() as conn:
            # Tabela de usuários
            conn.execute("""
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT,
                    display_name TEXT,
                    photo_url TEXT,
                    created_at TEXT,
                    height REAL,
                    target_weight REAL
                )
            """)
            # Tabela de registros de IMC
            conn.execute("""
                CREATE TABLE IF NOT EXISTS records (
                    id TEXT PRIMARY KEY,
                    user_id TEXT,
                    weight REAL,
                    height REAL,
                    bmi REAL,
                    timestamp TEXT,
                    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
                )
            """)
            conn.commit()

    def get_user(self, user_id):
        with self._get_connection() as conn:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            if row:
                return dict(row)
            return None

    def create_or_update_user(self, user_id, email, display_name, photo_url):
        with self._get_connection() as conn:
            existing = conn.execute("SELECT id FROM users WHERE id = ?", (user_id,)).fetchone()
            now_str = datetime.utcnow().isoformat()
            if existing:
                conn.execute("""
                    UPDATE users 
                    SET email = ?, display_name = ?, photo_url = ?
                    WHERE id = ?
                """, (email, display_name, photo_url, user_id))
            else:
                conn.execute("""
                    INSERT INTO users (id, email, display_name, photo_url, created_at, height, target_weight)
                    VALUES (?, ?, ?, ?, ?, NULL, NULL)
                """, (user_id, email, display_name, photo_url, now_str))
            conn.commit()
        return self.get_user(user_id)

    def update_profile(self, user_id, height, target_weight):
        with self._get_connection() as conn:
            conn.execute("""
                UPDATE users 
                SET height = ?, target_weight = ?
                WHERE id = ?
            """, (height, target_weight, user_id))
            conn.commit()
        return self.get_user(user_id)

    def get_records(self, user_id):
        with self._get_connection() as conn:
            rows = conn.execute("""
                SELECT * FROM records 
                WHERE user_id = ? 
                ORDER BY timestamp DESC
            """, (user_id,)).fetchall()
            return [dict(row) for row in rows]

    def create_record(self, user_id, weight, height, bmi, timestamp=None):
        record_id = str(uuid.uuid4())
        if not timestamp:
            timestamp = datetime.utcnow().isoformat()
        
        with self._get_connection() as conn:
            conn.execute("""
                INSERT INTO records (id, user_id, weight, height, bmi, timestamp)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (record_id, user_id, weight, height, bmi, timestamp))
            conn.commit()
            
        return {"id": record_id, "user_id": user_id, "weight": weight, "height": height, "bmi": bmi, "timestamp": timestamp}

    def update_record(self, user_id, record_id, weight, height, bmi):
        with self._get_connection() as conn:
            # Verifica se o registro pertence ao usuário antes de alterar
            cursor = conn.execute("UPDATE records SET weight = ?, height = ?, bmi = ? WHERE id = ? AND user_id = ?", 
                                  (weight, height, bmi, record_id, user_id))
            conn.commit()
            return cursor.rowcount > 0

    def delete_record(self, user_id, record_id):
        with self._get_connection() as conn:
            # Verifica se o registro pertence ao usuário antes de excluir
            cursor = conn.execute("DELETE FROM records WHERE id = ? AND user_id = ?", (record_id, user_id))
            conn.commit()
            return cursor.rowcount > 0


class FirestoreDB(DatabaseInterface):
    """Implementação em nuvem usando Firebase Firestore."""
    
    def __init__(self):
        if not firebase_admin or not firestore:
            raise ImportError("Dependências do Firebase não estão instaladas. Verifique o arquivo requirements.txt")
        self.db = firestore.client()

    def get_user(self, user_id):
        doc_ref = self.db.collection("users").document(user_id)
        doc = doc_ref.get()
        if doc.exists:
            data = doc.to_dict()
            data["id"] = doc.id
            return data
        return None

    def create_or_update_user(self, user_id, email, display_name, photo_url):
        doc_ref = self.db.collection("users").document(user_id)
        doc = doc_ref.get()
        if doc.exists:
            doc_ref.update({
                "email": email,
                "display_name": display_name,
                "photo_url": photo_url
            })
        else:
            doc_ref.set({
                "email": email,
                "display_name": display_name,
                "photo_url": photo_url,
                "created_at": datetime.utcnow().isoformat(),
                "height": None,
                "target_weight": None
            })
        return self.get_user(user_id)

    def update_profile(self, user_id, height, target_weight):
        doc_ref = self.db.collection("users").document(user_id)
        doc_ref.update({
            "height": height,
            "target_weight": target_weight
        })
        return self.get_user(user_id)

    def get_records(self, user_id):
        # Seleciona registros cujo uid corresponde ao user_id, ordenados por data decrescente
        query = self.db.collection("records").where("uid", "==", user_id).order_by("timestamp", direction=firestore.Query.DESCENDING)
        docs = query.stream()
        records = []
        for doc in docs:
            data = doc.to_dict()
            data["id"] = doc.id
            # Converte timestamps do firestore para strings ISO se necessário
            if isinstance(data.get("timestamp"), datetime):
                data["timestamp"] = data["timestamp"].isoformat()
            records.append(data)
        return records

    def create_record(self, user_id, weight, height, bmi, timestamp=None):
        if not timestamp:
            timestamp = datetime.utcnow()
        elif isinstance(timestamp, str):
            try:
                timestamp = datetime.fromisoformat(timestamp)
            except ValueError:
                timestamp = datetime.utcnow()
                
        doc_ref = self.db.collection("records").document()
        doc_ref.set({
            "uid": user_id,
            "weight": weight,
            "height": height,
            "bmi": bmi,
            "timestamp": timestamp
        })
        
        # Formata o retorno
        ret_timestamp = timestamp.isoformat() if isinstance(timestamp, datetime) else timestamp
        return {"id": doc_ref.id, "user_id": user_id, "weight": weight, "height": height, "bmi": bmi, "timestamp": ret_timestamp}

    def update_record(self, user_id, record_id, weight, height, bmi):
        doc_ref = self.db.collection("records").document(record_id)
        doc = doc_ref.get()
        if doc.exists:
            data = doc.to_dict()
            if data.get("uid") == user_id:
                doc_ref.update({
                    "weight": weight,
                    "height": height,
                    "bmi": bmi
                })
                return True
        return False

    def delete_record(self, user_id, record_id):
        doc_ref = self.db.collection("records").document(record_id)
        doc = doc_ref.get()
        if doc.exists:
            data = doc.to_dict()
            if data.get("uid") == user_id:
                doc_ref.delete()
                return True
        return False
