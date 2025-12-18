const jwt = require('jsonwebtoken');

// JWT secret key (in production, use environment variable)
const JWT_SECRET = 'campus_port_secret_key_2024';

// Middleware to verify JWT token
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
        return res.status(401).json({ 
            success: false, 
            message: 'Access token required' 
        });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({ 
                success: false, 
                message: 'Invalid or expired token' 
            });
        }
        req.user = user;
        next();
    });
};

// Generate JWT token
const generateToken = (user, role = 'teacher') => {
    return jwt.sign(
        {
            id: user.id,
            username: user.username,
            role: role
        },
        JWT_SECRET,
        { expiresIn: '24h' }
    );
};

// Middleware to check for teacher role
const requireTeacher = (req, res, next) => {
    if (req.user && req.user.role === 'teacher') {
        next();
    } else {
        res.status(403).json({ success: false, message: 'Access denied: Teachers only' });
    }
};

module.exports = { authenticateToken, generateToken, JWT_SECRET, requireTeacher }; 