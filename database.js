const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// Create database connection
const dbPath = path.join(__dirname, 'campus_port.db');
const db = new sqlite3.Database(dbPath);

// Initialize database tables
function initializeDatabase() {
    return new Promise((resolve, reject) => {
        // Create teachers table
        db.run(`
            CREATE TABLE IF NOT EXISTS teachers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password TEXT NOT NULL,
                email TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        `, (err) => {
            if (err) {
                console.error('Error creating teachers table:', err);
                reject(err);
                return;
            }

            // Create subjects table
            db.run(`
                CREATE TABLE IF NOT EXISTS subjects (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT UNIQUE NOT NULL,
                    description TEXT,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `, (err) => {
                if (err) {
                    console.error('Error creating subjects table:', err);
                    reject(err);
                    return;
                }

                // Create files table
                db.run(`
                    CREATE TABLE IF NOT EXISTS files (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        filename TEXT NOT NULL,
                        original_name TEXT NOT NULL,
                        file_path TEXT NOT NULL,
                        subject_id INTEGER,
                        uploaded_by INTEGER,
                        file_size INTEGER,
                        mime_type TEXT,
                        uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                        FOREIGN KEY (subject_id) REFERENCES subjects (id),
                        FOREIGN KEY (uploaded_by) REFERENCES teachers (id)
                    )
                `, (err) => {
                    if (err) {
                        console.error('Error creating files table:', err);
                        reject(err);
                        return;
                    }

                    // Create students table
                    db.run(`
                        CREATE TABLE IF NOT EXISTS students (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            username TEXT UNIQUE NOT NULL,
                            password TEXT NOT NULL,
                            email TEXT,
                            roll TEXT,
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                        )
                    `, (err) => {
                        if (err) {
                            console.error('Error creating students table:', err);
                            reject(err);
                            return;
                        }

                        // Insert default teacher account
                        insertDefaultTeacher().then(() => {
                            console.log('✅ Database initialized successfully');
                            resolve();
                        }).catch(reject);
                    });
                });
            });
        });
    });
}

// Insert default teacher account
function insertDefaultTeacher() {
    return new Promise((resolve, reject) => {
        const bcrypt = require('bcryptjs');
        const hashedPassword = bcrypt.hashSync('teacher123', 10);
        
        db.run(`
            INSERT OR IGNORE INTO teachers (username, password, email) 
            VALUES (?, ?, ?)
        `, ['teacher', hashedPassword, 'teacher@campus.edu'], (err) => {
            if (err) {
                console.error('Error inserting default teacher:', err);
                reject(err);
            } else {
                console.log('✅ Default teacher account created (username: teacher, password: teacher123)');
                resolve();
            }
        });
    });
}

// Database helper functions
const dbHelpers = {
    // Get all subjects
    getAllSubjects: () => {
        return new Promise((resolve, reject) => {
            db.all('SELECT * FROM subjects ORDER BY name', (err, rows) => {
                if (err) reject(err);
                else resolve(rows);
            });
        });
    },

    // Get subject by ID
    getSubjectById: (id) => {
        return new Promise((resolve, reject) => {
            db.get('SELECT * FROM subjects WHERE id = ?', [id], (err, row) => {
                if (err) reject(err);
                else resolve(row);
            });
        });
    },

    // Add new subject
    addSubject: (name, description = '') => {
        return new Promise((resolve, reject) => {
            db.run('INSERT INTO subjects (name, description) VALUES (?, ?)', 
                [name, description], function(err) {
                if (err) reject(err);
                else resolve(this.lastID);
            });
        });
    },

    // Update subject
    updateSubject: (id, name, description) => {
        return new Promise((resolve, reject) => {
            db.run('UPDATE subjects SET name = ?, description = ? WHERE id = ?', 
                [name, description, id], function(err) {
                if (err) reject(err);
                else resolve(this.changes);
            });
        });
    },

    // Delete subject
    deleteSubject: (id) => {
        return new Promise((resolve, reject) => {
            db.run('DELETE FROM subjects WHERE id = ?', [id], function(err) {
                if (err) reject(err);
                else resolve(this.changes);
            });
        });
    },

    // Get files by subject
    getFilesBySubject: (subjectId) => {
        return new Promise((resolve, reject) => {
            db.all(`
                SELECT f.*, s.name as subject_name, t.username as uploaded_by_name 
                FROM files f 
                JOIN subjects s ON f.subject_id = s.id 
                JOIN teachers t ON f.uploaded_by = t.id 
                WHERE f.subject_id = ?
                ORDER BY f.uploaded_at DESC
            `, [subjectId], (err, rows) => {
                if (err) reject(err);
                else resolve(rows);
            });
        });
    },

    // Add file record
    addFile: (fileData) => {
        return new Promise((resolve, reject) => {
            db.run(`
                INSERT INTO files (filename, original_name, file_path, subject_id, uploaded_by, file_size, mime_type) 
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `, [
                fileData.filename,
                fileData.originalName,
                fileData.filePath,
                fileData.subjectId,
                fileData.uploadedBy,
                fileData.fileSize,
                fileData.mimeType
            ], function(err) {
                if (err) reject(err);
                else resolve(this.lastID);
            });
        });
    },

    // Delete file
    deleteFile: (id) => {
        return new Promise((resolve, reject) => {
            db.run('DELETE FROM files WHERE id = ?', [id], function(err) {
                if (err) reject(err);
                else resolve(this.changes);
            });
        });
    },

    // Get file by ID
    getFileById: (id) => {
        return new Promise((resolve, reject) => {
            db.get('SELECT * FROM files WHERE id = ?', [id], (err, row) => {
                if (err) reject(err);
                else resolve(row);
            });
        });
    },

    // Teacher authentication
    authenticateTeacher: (username, password) => {
        return new Promise((resolve, reject) => {
            db.get('SELECT * FROM teachers WHERE username = ?', [username], (err, teacher) => {
                if (err) {
                    reject(err);
                } else if (!teacher) {
                    resolve(null);
                } else {
                    const bcrypt = require('bcryptjs');
                    const isValid = bcrypt.compareSync(password, teacher.password);
                    resolve(isValid ? teacher : null);
                }
            });
        });
    },

    // Register student
    registerStudent: (username, password, email, roll) => {
        return new Promise((resolve, reject) => {
            const bcrypt = require('bcryptjs');
            const hashedPassword = bcrypt.hashSync(password, 10);
            db.run(
                'INSERT INTO students (username, password, email, roll) VALUES (?, ?, ?, ?)',
                [username, hashedPassword, email, roll],
                function(err) {
                    if (err) reject(err);
                    else resolve(this.lastID);
                }
            );
        });
    },

    // Authenticate student
    authenticateStudent: (username, password) => {
        return new Promise((resolve, reject) => {
            db.get('SELECT * FROM students WHERE username = ?', [username], (err, student) => {
                if (err) {
                    reject(err);
                } else if (!student) {
                    resolve(null);
                } else {
                    const bcrypt = require('bcryptjs');
                    const isValid = bcrypt.compareSync(password, student.password);
                    resolve(isValid ? student : null);
                }
            });
        });
    }
};

module.exports = { db, initializeDatabase, dbHelpers }; 