module.exports = (req, res) => {
  res.setHeader('Content-Type', 'application/json');

  res.status(200).json({
    success: true,
    name: 'DFS API',
    version: '1.0.0',
    owner: 'DFS API Tech',
    status: 'online',
    message: 'DFS API backend is running',
    endpoints: {
      modules: '/api/v1/modules',
      movies: '/api/v1/movies'
    }
  });
};
