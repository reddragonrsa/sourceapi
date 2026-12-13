const { getModules } = require('./module-status');

module.exports = (req, res) => {
  if (req.method !== 'GET') {
    return res.status(405).json({
      success: false,
      error: 'Method not allowed'
    });
  }

  res.status(200).json({
    success: true,
    name: 'DFS API',
    total: getModules().length,
    modules: getModules()
  });
};
