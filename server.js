const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const bodyParser = require('body-parser');

// Import our modules
const { initializeDatabase, dbHelpers } = require('./database');
const { authenticateToken, generateToken, requireTeacher } = require('./auth');

const app = express();
const PORT = 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use('/uploads', express.static('uploads'));
app.use(express.static('public'));

// Create uploads directory if it doesn't exist
const uploadPath = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadPath)) {
    fs.mkdirSync(uploadPath, { recursive: true });
}

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        // Always use temp folder first, we'll move the file later
        const tempFolder = path.join(uploadPath, 'temp');
        fs.mkdirSync(tempFolder, { recursive: true });
        cb(null, tempFolder);
    },
    filename: (req, file, cb) => {
        // Keep original filename but add timestamp to avoid conflicts
        const timestamp = Date.now();
        const ext = path.extname(file.originalname);
        const name = path.basename(file.originalname, ext);
        cb(null, `${name}_${timestamp}${ext}`);
    }
});

const upload = multer({ 
    storage,
    limits: {
        fileSize: 50 * 1024 * 1024 // 50MB limit
    },
    fileFilter: (req, file, cb) => {
        // Allow common document types
        const allowedTypes = [
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-powerpoint',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'text/plain',
            'image/jpeg',
            'image/png',
            'image/gif'
        ];
        
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('File type not allowed'), false);
        }
    }
});

// Initialize database on startup
initializeDatabase().catch(console.error);

// ==================== AUTHENTICATION ROUTES ====================

// Student registration
app.post('/api/auth/register-student', async (req, res) => {
    try {
        const { username, password, email, roll } = req.body;
        if (!username || !password || !email || !roll) {
            return res.status(400).json({ success: false, message: 'All fields are required' });
        }
        const id = await dbHelpers.registerStudent(username, password, email, roll);
        res.json({ success: true, message: 'Student registered successfully', id });
    } catch (error) {
        console.error('Student registration error:', error);
        res.status(500).json({ success: false, message: 'Internal server error' });
    }
});

// Student login
app.post('/api/auth/login-student', async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ success: false, message: 'Username and password are required' });
        }
        const student = await dbHelpers.authenticateStudent(username, password);
        if (!student) {
            return res.status(401).json({ success: false, message: 'Invalid username or password' });
        }
        const token = generateToken(student, 'student');
        res.json({
            success: true,
            message: 'Login successful',
            token,
            user: {
                id: student.id,
                username: student.username,
                email: student.email,
                roll: student.roll
            }
        });
    } catch (error) {
        console.error('Student login error:', error);
        res.status(500).json({ success: false, message: 'Internal server error' });
    }
});

// Teacher login
app.post('/api/auth/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({
                success: false,
                message: 'Username and password are required'
            });
        }
        const teacher = await dbHelpers.authenticateTeacher(username, password);
        if (!teacher) {
            return res.status(401).json({
                success: false,
                message: 'Invalid username or password'
            });
        }
        const token = generateToken(teacher, 'teacher');
        res.json({
            success: true,
            message: 'Login successful',
            token,
            user: {
                id: teacher.id,
                username: teacher.username,
                email: teacher.email
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({
            success: false,
            message: 'Internal server error'
        });
    }
});

// ==================== SUBJECT ROUTES ====================

// Get all subjects (public - for students)
app.get('/api/subjects', async (req, res) => {
    try {
        const subjects = await dbHelpers.getAllSubjects();
        
        // Get file count for each subject
        const subjectsWithFileCount = await Promise.all(
            subjects.map(async (subject) => {
                const files = await dbHelpers.getFilesBySubject(subject.id);
                return {
                    ...subject,
                    fileCount: files.length
                };
            })
        );
        
        res.json({
            success: true,
            data: subjectsWithFileCount
        });
    } catch (error) {
        console.error('Error fetching subjects:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch subjects'
        });
    }
});

// Add new subject (teacher only)
app.post('/api/subjects', authenticateToken, requireTeacher, async (req, res) => {
    try {
        const { name, description } = req.body;
        
        if (!name) {
            return res.status(400).json({
                success: false,
                message: 'Subject name is required'
            });
        }

        const subjectId = await dbHelpers.addSubject(name, description || '');
        
        res.status(201).json({
            success: true,
            message: 'Subject created successfully',
            data: { id: subjectId, name, description }
        });
    } catch (error) {
        console.error('Error creating subject:', error);
        if (error.message.includes('UNIQUE constraint failed')) {
            res.status(400).json({
                success: false,
                message: 'Subject with this name already exists'
            });
        } else {
            res.status(500).json({
                success: false,
                message: 'Failed to create subject'
            });
        }
    }
});

// Update subject (teacher only)
app.put('/api/subjects/:id', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        const { name, description } = req.body;
        
        if (!name) {
            return res.status(400).json({
                success: false,
                message: 'Subject name is required'
            });
        }

        const changes = await dbHelpers.updateSubject(id, name, description || '');
        
        if (changes === 0) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        res.json({
            success: true,
            message: 'Subject updated successfully'
        });
    } catch (error) {
        console.error('Error updating subject:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update subject'
        });
    }
});

// Delete subject (teacher only)
app.delete('/api/subjects/:id', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        // Check if subject has files
        const files = await dbHelpers.getFilesBySubject(id);
        if (files.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Cannot delete subject with existing files'
            });
        }

        const changes = await dbHelpers.deleteSubject(id);
        
        if (changes === 0) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        res.json({
            success: true,
            message: 'Subject deleted successfully'
        });
    } catch (error) {
        console.error('Error deleting subject:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete subject'
        });
    }
});

// ==================== FILE ROUTES ====================

// Get files by subject (public - for students)
app.get('/api/subjects/:id/files', async (req, res) => {
    try {
        const { id } = req.params;
        
        // Verify subject exists
        const subject = await dbHelpers.getSubjectById(id);
        if (!subject) {
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        const files = await dbHelpers.getFilesBySubject(id);
        
        res.json({
            success: true,
            data: {
                subject,
                files
            }
        });
    } catch (error) {
        console.error('Error fetching files:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch files'
        });
    }
});

// Upload file (teacher only)
app.post('/api/upload', authenticateToken, requireTeacher, upload.single('file'), async (req, res) => {
    try {
        console.log('Upload request received');
        console.log('User:', req.user);
        console.log('Headers:', req.headers);
        
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'No file uploaded'
            });
        }

        const subjectId = req.body.subjectId || req.query.subjectId;
        
        if (!subjectId) {
            // Clean up the uploaded file if no subjectId
            if (req.file.path) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(400).json({
                success: false,
                message: 'Subject ID is required'
            });
        }

        // Verify subject exists
        const subject = await dbHelpers.getSubjectById(subjectId);
        if (!subject) {
            // Clean up the uploaded file if subject doesn't exist
            if (req.file.path) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(404).json({
                success: false,
                message: 'Subject not found'
            });
        }

        // If file was uploaded to temp folder, move it to the correct subject folder
        let finalFilePath = req.file.path;
        let finalFileName = req.file.filename;
        
        if (req.file.destination.includes('temp')) {
            const subjectFolder = path.join(uploadPath, subjectId.toString());
            const newFilePath = path.join(subjectFolder, req.file.filename);
            
            // Move file to correct location
            fs.renameSync(req.file.path, newFilePath);
            finalFilePath = newFilePath;
        }

        // Save file record to database
        const fileData = {
            filename: finalFileName,
            originalName: req.file.originalname,
            filePath: `/uploads/${subjectId}/${finalFileName}`,
            subjectId: parseInt(subjectId),
            uploadedBy: req.user.id,
            fileSize: req.file.size,
            mimeType: req.file.mimetype
        };

        const fileId = await dbHelpers.addFile(fileData);

        res.status(201).json({
            success: true,
            message: 'File uploaded successfully',
            data: {
                id: fileId,
                filename: finalFileName,
                originalName: req.file.originalname,
                filePath: fileData.filePath,
                fileSize: req.file.size,
                mimeType: req.file.mimetype
            }
        });
    } catch (error) {
        console.error('Upload error:', error);
        // Clean up uploaded file on error
        if (req.file && req.file.path && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to upload file'
        });
    }
});

// Delete file (teacher only)
app.delete('/api/files/:id', authenticateToken, async (req, res) => {
    try {
        const { id } = req.params;
        
        // Get file info
        const file = await dbHelpers.getFileById(id);
        if (!file) {
            return res.status(404).json({
                success: false,
                message: 'File not found'
            });
        }

        // Delete physical file
        const filePath = path.join(__dirname, file.file_path);
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }

        // Delete from database
        await dbHelpers.deleteFile(id);

        res.json({
            success: true,
            message: 'File deleted successfully'
        });
    } catch (error) {
        console.error('Error deleting file:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete file'
        });
    }
});

// ==================== FRONTEND ROUTES ====================

// Serve landing page
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'html', 'landing.html'));
});

// Serve student portal at /student
app.get('/student', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/html/student.html'));
});

// Serve teacher page
app.get('/teacher', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'html', 'teacher.html'));
});

// Serve teacher login page
app.get('/teacher-login', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'html', 'teacher-login.html'));
});

// Error handling middleware
app.use((error, req, res, next) => {
    console.error('Server error:', error);
    res.status(500).json({
        success: false,
        message: 'Internal server error'
    });
});

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Route not found'
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`🚀 Campus Portal Server running at http://localhost:${PORT}`);
    console.log(`📚 Student Portal: http://localhost:${PORT}/student`);
    console.log(`👨‍🏫 Teacher Portal: http://localhost:${PORT}/teacher-login`);
    console.log(`🔑 Default Teacher Login: username: teacher, password: teacher123`);
});
